/**
 * Edit Warehouse — the shell around the four edit tabs (designs 16–19), routed at
 * /warehouses/:id/edit[/contact|/storage|/operations].
 *
 * The shell owns the per-tab header, the tab row, the warehouse summary card (Details and Contact),
 * the sticky Cancel / Save Changes footer and the leave dialog. It provides WarehouseEditStore, so
 * the tab components in its outlet share one draft and switching tabs keeps every edit. Save
 * Changes validates and saves all tabs at once.
 *
 * MOCK: the data is served by warehouse-edit.mock.ts through WarehouseEditApi (any :id shows the
 * same warehouse); see that service for the real endpoints it stands in for.
 *
 * Guarded by `warehouse.profile.edit` (PATCH /warehouses/{id}'s x-permission). Cancel and a save
 * return to the warehouse profile at /warehouses/:id.
 */
import { CommonModule } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  HostListener,
  ViewChild,
  computed,
  inject,
  signal,
  type ElementRef,
  type OnInit,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterOutlet } from '@angular/router';
import { DialogFocusDirective } from '../farmers/dialog-focus.directive';
import { WIZARD_STEPS, type WizardStep } from './warehouse-draft';
import { WarehouseEditStore } from './warehouse-edit.store';
import { WAREHOUSE_EDIT_STRINGS as S } from './warehouse-edit.strings';

/** Material Symbols names: page-header chip and tab icons, per the designs. */
const HEAD_ICONS: Record<WizardStep, string> = {
  details: 'home',
  contact: 'call',
  storage: 'stacks',
  operations: 'inventory_2',
};
const TAB_ICONS: Record<WizardStep, string> = {
  details: 'description',
  contact: 'call',
  storage: 'shelves',
  operations: 'schedule',
};
/** Child route path of each tab ('' is the Details tab at /warehouses/:id/edit). */
const TAB_PATH: Record<WizardStep, string> = { details: '', contact: 'contact', storage: 'storage', operations: 'operations' };
/** How long "Changes saved." stays visible before returning to the profile. UI timing, not a business rule. */
const SUCCESS_REDIRECT_MS = 1200;

@Component({
  selector: 'tohfa-warehouse-edit',
  standalone: true,
  imports: [CommonModule, RouterOutlet, DialogFocusDirective],
  providers: [WarehouseEditStore],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [
    `
      :host {
        display: flex;
        flex-direction: column;
        gap: var(--space-14);
        font-family: var(--font);
        color: var(--tohfa-ink);
      }
      .icon {
        font-size: var(--icon-btn);
      }

      /* ---------- Header ---------- */
      .head {
        display: flex;
        align-items: center;
        gap: var(--space-12);
      }
      .back-tile {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        width: 36px;
        height: 36px;
        flex: none;
        border: var(--border-card);
        border-radius: 10px;
        background: var(--tohfa-surface);
        color: var(--tohfa-ink);
        cursor: pointer;
      }
      .back-tile:hover {
        background: var(--tohfa-amber-tint);
        border-color: var(--tohfa-amber);
        color: var(--tohfa-brown);
      }
      .head-chip {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        flex: none;
        width: var(--tohfa-min-touch-target);
        height: var(--tohfa-min-touch-target);
        border-radius: var(--r-sm);
        background: var(--tohfa-amber-tint);
        color: var(--tohfa-brown);
      }
      .head-chip .icon {
        font-size: var(--icon-nav);
      }
      .page-title {
        margin: 0;
        font-size: var(--fs-title);
        font-weight: var(--fw-xbold);
        line-height: 1.2;
        outline: none;
      }
      .page-subtitle {
        margin: var(--space-4) 0 0;
        font-size: var(--fs-cap);
        color: var(--tohfa-slate);
      }

      /* ---------- Tabs ---------- */
      .tabs {
        display: flex;
        flex-wrap: wrap;
        gap: var(--space-8);
        margin: 0;
        padding: 0;
        list-style: none;
      }
      .tab {
        display: inline-flex;
        align-items: center;
        gap: var(--space-6);
        min-height: var(--tohfa-min-touch-target);
        padding: 0 var(--space-18);
        border: var(--border-card);
        border-radius: var(--tohfa-radius-button);
        background: var(--tohfa-surface);
        color: var(--tohfa-ink);
        font-family: var(--font);
        font-size: var(--fs-dense);
        font-weight: var(--fw-bold);
        cursor: pointer;
      }
      .tab:hover {
        background: var(--tohfa-page);
      }
      .tab:focus-visible {
        outline: none;
        box-shadow: var(--tohfa-focus-ring);
      }
      .tab.active,
      .tab.active:hover {
        border-color: var(--tohfa-amber);
        background: var(--tohfa-amber);
        color: var(--tohfa-neutral-white);
      }

      /* ---------- Summary card ---------- */
      .summary {
        display: flex;
        align-items: center;
        gap: var(--space-14);
        padding: var(--space-12) var(--space-16);
        border: var(--border-card);
        border-radius: var(--r-card);
        background: var(--tohfa-surface);
      }
      .photo {
        display: flex;
        flex: none;
        align-items: center;
        justify-content: center;
        width: var(--tohfa-min-touch-target);
        height: var(--tohfa-min-touch-target);
        border: var(--border-card);
        border-radius: var(--r-sm);
        background: var(--tohfa-neutral-chip-alt);
        color: var(--tohfa-muted);
        font-size: var(--fs-badge-s);
        text-align: center;
        overflow: hidden;
      }
      .photo img {
        width: 100%;
        height: 100%;
        object-fit: cover;
      }
      .summary-body {
        flex: 1;
        min-width: 0;
      }
      .summary-name {
        margin: 0;
        font-size: var(--fs-card);
        font-weight: var(--fw-xbold);
      }
      .summary-meta {
        display: flex;
        flex-wrap: wrap;
        gap: var(--space-6);
        margin: var(--space-4) 0 0;
        font-size: var(--fs-cap);
        color: var(--tohfa-slate);
      }
      .summary-meta .sep {
        color: var(--tohfa-muted);
      }

      /* ---------- Notices ---------- */
      .notice {
        margin: 0;
      }

      /* ---------- State ---------- */
      .state {
        display: flex;
        flex-direction: column;
        align-items: flex-start;
        gap: var(--space-12);
        padding: var(--space-24);
        border: var(--border-card);
        border-radius: var(--r-card);
        background: var(--tohfa-surface);
        color: var(--tohfa-slate);
      }

      /* ---------- Footer ---------- */
      .footer {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        justify-content: flex-end;
        gap: var(--space-12);
        padding: var(--space-6) 0 0;
      }
      .btn {
        min-width: calc(var(--tohfa-min-touch-target) * 2.5);
        min-height: var(--tohfa-min-touch-target);
        border-radius: var(--tohfa-radius-button);
      }
      .btn-cancel {
        border: 1px solid var(--err);
        background: var(--tohfa-surface);
        color: var(--err);
      }
      .btn-cancel:hover:not(:disabled) {
        background: var(--err-bg);
      }

      /* ---------- Leave dialog ---------- */
      .dialog-title {
        margin: 0 0 var(--space-8);
        font-size: var(--fs-title-dialog);
        font-weight: var(--fw-bold);
      }
      .dialog-body {
        margin: 0 0 var(--space-18);
        color: var(--tohfa-slate);
        font-size: var(--fs-body);
      }
      .dialog-actions {
        display: flex;
        justify-content: flex-end;
        gap: var(--space-10);
      }
      .dialog-actions .tohfa-btn {
        min-height: var(--tohfa-min-touch-target);
        border-radius: var(--tohfa-radius-button);
      }
    `,
  ],
  template: `
    <header class="head">
      <button type="button" class="back-tile" [attr.aria-label]="S.BACK" [title]="S.BACK" (click)="cancel()">
        <span class="material-symbols-outlined icon" aria-hidden="true">arrow_back</span>
      </button>
      <span class="head-chip" aria-hidden="true"><span class="material-symbols-outlined icon">{{ headIcons[tab()] }}</span></span>
      <h1 class="page-title" tabindex="-1" #title>{{ S.HEAD[tab()].title }}</h1>
    </header>

    <nav [attr.aria-label]="S.TABS_LABEL">
      <ul class="tabs">
        <li *ngFor="let t of tabs">
          <button type="button" class="tab" [class.active]="tab() === t" [attr.aria-current]="tab() === t ? 'page' : null" (click)="goTo(t)">
            <span class="material-symbols-outlined icon" aria-hidden="true">{{ tabIcons[t] }}</span>{{ S.TAB[t] }}
          </button>
        </li>
      </ul>
    </nav>

    <ng-container [ngSwitch]="store.state()">
      <div class="state" *ngSwitchCase="'loading'" role="status">{{ S.LOADING }}</div>
      <div class="state" *ngSwitchCase="'not_found'" role="alert">
        {{ S.LOAD_NOT_FOUND }}
        <button type="button" class="tohfa-btn tohfa-btn-outline-amber btn" (click)="leave()">{{ S.BACK }}</button>
      </div>
      <div class="state" *ngSwitchCase="'error'" role="alert">
        {{ S.LOAD_ERROR }}
        <button type="button" class="tohfa-btn tohfa-btn-outline-amber btn" (click)="reload()">{{ S.RETRY }}</button>
      </div>
    </ng-container>

    <section class="summary" *ngIf="store.state() === 'ready' && showSummary()" [attr.aria-label]="summary().name">
      <span class="photo">
        <img *ngIf="store.imagePreview() as src; else noPhoto" [src]="src" [alt]="S.IMAGE_CURRENT" />
        <ng-template #noPhoto><span class="material-symbols-outlined icon" aria-hidden="true">warehouse</span></ng-template>
      </span>
      <div class="summary-body">
        <h2 class="summary-name">{{ summary().name }}</h2>
        <p class="summary-meta">
          <span>{{ S.metaPair(S.META_ID, summary().displayId) }}</span>
          <span class="sep" aria-hidden="true">|</span>
          <span>{{ S.metaPair(S.META_CODE, summary().code) }}</span>
          <span class="sep" aria-hidden="true">|</span>
          <span>{{ S.metaPair(S.META_TYPE, summary().type) }}</span>
        </p>
      </div>
      <span class="tohfa-badge" [class.tohfa-badge-success]="summary().active" [class.tohfa-badge-neutral]="!summary().active">
        {{ summary().active ? S.STATUS_BADGE.ACTIVE : S.STATUS_BADGE.INACTIVE }}
      </span>
    </section>

    <div [hidden]="store.state() !== 'ready'">
      <router-outlet (activate)="onActivate()"></router-outlet>
    </div>

    <ng-container *ngIf="store.state() === 'ready'">
      <p class="tohfa-banner notice" role="status" *ngIf="store.notice() as n"
        [class.tohfa-banner-success]="n.kind === 'success'" [class.tohfa-banner-danger]="n.kind === 'danger'">
        <span class="material-symbols-outlined icon" aria-hidden="true">{{ n.kind === 'success' ? 'check_circle' : 'error' }}</span>{{ n.text }}
      </p>

      <footer class="footer">
        <button type="button" class="tohfa-btn btn btn-cancel" [disabled]="store.saving()" (click)="cancel()">{{ S.BTN_CANCEL }}</button>
        <button type="button" class="tohfa-btn tohfa-btn-primary btn" [disabled]="store.saving()" (click)="save()">
          {{ store.saving() ? S.SAVING : S.BTN_SAVE }}
        </button>
      </footer>
    </ng-container>

    <div class="tohfa-dialog-scrim" *ngIf="confirmLeave()" (click)="confirmLeave.set(false)">
      <div class="tohfa-dialog" role="alertdialog" aria-modal="true" aria-labelledby="whe-leave-title" aria-describedby="whe-leave-body"
        tohfaDialogFocus (dialogClose)="confirmLeave.set(false)" (click)="$event.stopPropagation()">
        <h2 class="dialog-title" id="whe-leave-title">{{ S.LEAVE_TITLE }}</h2>
        <p class="dialog-body" id="whe-leave-body">{{ S.LEAVE_BODY }}</p>
        <div class="dialog-actions">
          <button type="button" class="tohfa-btn tohfa-btn-cancel" data-autofocus (click)="confirmLeave.set(false)">{{ S.LEAVE_STAY }}</button>
          <button type="button" class="tohfa-btn tohfa-btn-danger-l" (click)="leave()">{{ S.LEAVE_DISCARD }}</button>
        </div>
      </div>
    </div>
  `,
})
export class WarehouseEditComponent implements OnInit {
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);
  readonly store = inject(WarehouseEditStore);
  readonly S = S;
  readonly tabs = WIZARD_STEPS;
  readonly headIcons = HEAD_ICONS;
  readonly tabIcons = TAB_ICONS;

  readonly tab = signal<WizardStep>('details');
  readonly confirmLeave = signal(false);
  /** Set once leaving is decided, so the route guard and beforeunload do not ask again. */
  private leaving = false;

  @ViewChild('title') private titleRef?: ElementRef<HTMLElement>;

  readonly showSummary = computed(() => this.tab() === 'details' || this.tab() === 'contact');
  readonly summary = computed(() => {
    const w = this.store.warehouse();
    return {
      displayId: this.store.displayId(),
      name: w?.name ?? '',
      code: w?.code ?? '',
      type: w ? S.TYPES[w.type] : '',
      active: w?.isActive ?? false,
    };
  });

  ngOnInit(): void {
    this.route.paramMap.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((params) => {
      void this.store.load(params.get('id') ?? '');
    });
    this.destroyRef.onDestroy(() => this.store.dispose());
  }

  /** The active tab comes from the child route's `data.tab`. */
  onActivate(): void {
    const tab = this.route.firstChild?.snapshot.data['tab'] as WizardStep | undefined;
    if (tab !== undefined && WIZARD_STEPS.includes(tab)) this.tab.set(tab);
  }

  goTo(tab: WizardStep): void {
    const path = TAB_PATH[tab];
    void this.router.navigate(path === '' ? ['./'] : [path], { relativeTo: this.route }).then(() => {
      // Move focus to the new tab's title so keyboard and screen-reader users land at its top.
      this.titleRef?.nativeElement.focus();
    });
  }

  reload(): void {
    void this.store.load(this.store.id());
  }

  async save(): Promise<void> {
    const outcome = await this.store.save();
    if (outcome.kind === 'invalid') {
      if (outcome.step !== this.tab()) this.goTo(outcome.step);
      return;
    }
    if (outcome.kind === 'saved') {
      this.leaving = true;
      setTimeout(() => void this.router.navigate(['/warehouses', this.store.id()]), SUCCESS_REDIRECT_MS);
    }
  }

  cancel(): void {
    if (this.store.state() === 'ready' && this.store.dirty()) {
      this.confirmLeave.set(true);
      return;
    }
    this.leave();
  }

  leave(): void {
    this.confirmLeave.set(false);
    this.leaving = true;
    void this.router.navigate(['/warehouses', this.store.id()]);
  }

  /** Used by the route's `unsavedChangesGuard` (app.routes.ts) for navigation away other than Cancel. */
  canLeave(): boolean {
    if (this.leaving || this.store.state() !== 'ready' || !this.store.dirty()) return true;
    return window.confirm(S.LEAVE_CONFIRM);
  }

  @HostListener('window:beforeunload', ['$event'])
  onBeforeUnload(event: BeforeUnloadEvent): void {
    if (!this.leaving && this.store.state() === 'ready' && this.store.dirty()) event.preventDefault();
  }
}
