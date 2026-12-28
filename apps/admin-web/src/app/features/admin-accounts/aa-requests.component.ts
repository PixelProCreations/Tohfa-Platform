/**
 * Mobile AdminRequestsApprovalScreen (BR-114 / BR-117), `?view=requests`: the PENDING requests to
 * move an admin to a higher role, from GET /admin/promotions (cursor paged, 100 a page, Load more).
 *
 * Three separate codes: admin.promotion.view lists, .approve and .reject decide; each button is
 * drawn only for its holder and the server checks again. Approval changes a role binding; it never
 * creates an account or a credential, so nothing here shows or generates a password. After a
 * decision (or a failed one, e.g. a 409) the list is re-read.
 */
import { ChangeDetectionStrategy, Component, DestroyRef, OnInit, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { RbacService } from '../../core/rbac.service';
import { errorMessage } from '../customers/customers.logic';
import type { PromotionRequestDto } from './admin-accounts.api';
import { AdminAccountsActor } from './admin-accounts.actor';
import { decisionErrorMessage, matrixGate, requestDecisionButtons, requestsGate, targetLookupEnabled } from './admin-accounts-governance.logic';
import { AdminAccountsNav } from './admin-accounts.nav';
import { AdminAccountsService } from './admin-accounts.service';
import { AA_STRINGS, aat } from './admin-accounts.strings';
import { AaPromotionCardComponent, type DecisionRequest } from './aa-promotion-card.component';

/** Transport page size (the server maximum), not a business threshold. */
const PAGE_LIMIT = 100;

interface Notice {
  tone: 'ok' | 'danger';
  title: string;
  body: string;
}

@Component({
  selector: 'tohfa-aa-requests',
  standalone: true,
  imports: [AaPromotionCardComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: ['../settings/settings-shared.css', '../workforce/workforce-shared.css', './admin-accounts.css'],
  template: `
    <div class="wf-page-header">
      <div class="wf-title-wrap">
        <span class="wf-title-chip"><span class="material-symbols-outlined" aria-hidden="true">upgrade</span></span>
        <div>
          <h1 class="wf-title">{{ s['adminGovernance.requests.title'] }}</h1>
          <p class="wf-page-sub">{{ s['adminGovernance.requests.subtitle'] }}</p>
        </div>
      </div>
      <button type="button" class="btn btn-outline btn-sm" (click)="nav.back()">
        <span class="material-symbols-outlined" aria-hidden="true">arrow_back</span>
        {{ s['adminGovernance.back'] }}
      </button>
    </div>

    @if (notice(); as n) {
      <div [class]="'note ' + n.tone" role="status">
        <strong>{{ n.title }}</strong>
        <div>{{ n.body }}</div>
      </div>
    }

    @if (!available()) {
      <div class="state" role="status">
        <span class="material-symbols-outlined wf-state-icon" aria-hidden="true">lock</span>
        <p class="state-title">{{ s['adminGovernance.requests.unavailable.title'] }}</p>
        <p class="state-subtitle">{{ s['adminGovernance.requests.unavailable.message'] }}</p>
      </div>
    } @else if (loading() && items().length === 0) {
      <div class="state" role="status"><p class="state-subtitle">{{ s['adminGovernance.requests.loading'] }}</p></div>
    } @else if (error() && items().length === 0) {
      <div class="state" role="alert">
        <p class="state-title">{{ s['adminGovernance.requests.loadError.title'] }}</p>
        <p class="state-subtitle">{{ error() }}</p>
        <button type="button" class="btn btn-outline btn-sm" (click)="reload()">{{ s['async.retry'] }}</button>
      </div>
    } @else if (items().length === 0) {
      <div class="state">
        <p class="state-title">{{ s['adminGovernance.requests.empty.title'] }}</p>
        <p class="state-subtitle">{{ s['adminGovernance.requests.empty.message'] }}</p>
      </div>
    } @else {
      <div class="aa-card-list">
        @for (item of items(); track item.id) {
          <tohfa-aa-promotion-card
            [dto]="item"
            [roles]="actor.roles()"
            [lookupTarget]="lookup()"
            [canApprove]="buttons().approve"
            [canReject]="buttons().reject"
            [busy]="busyId() !== null"
            (decide)="run($event)"
          ></tohfa-aa-promotion-card>
        }
      </div>
      @if (nextCursor() !== null) {
        <div class="btn-row">
          <button type="button" class="btn btn-outline" (click)="loadMore()" [disabled]="loading()">{{ s['adminGovernance.requests.loadMore'] }}</button>
        </div>
      }
    }
  `,
})
export class AaRequestsComponent implements OnInit {
  private readonly api = inject(AdminAccountsService);
  private readonly rbac = inject(RbacService);
  private readonly destroyRef = inject(DestroyRef);
  readonly actor = inject(AdminAccountsActor);
  readonly nav = inject(AdminAccountsNav);
  readonly s = AA_STRINGS;

  private readonly can = (code: string) => this.rbac.can(code);

  readonly available = computed(() => requestsGate(this.can).available);
  readonly buttons = computed(() => requestDecisionButtons(this.can));
  readonly lookup = computed(() => targetLookupEnabled(this.can));

  readonly items = signal<PromotionRequestDto[]>([]);
  readonly nextCursor = signal<string | null>(null);
  readonly loading = signal(false);
  readonly error = signal('');
  readonly busyId = signal<string | null>(null);
  readonly notice = signal<Notice | null>(null);

  ngOnInit(): void {
    if (!this.available()) return;
    // Role names are a nicety: without role.definition.view the codes are shown.
    if (matrixGate(this.can).available) this.actor.load();
    this.reload();
  }

  reload(): void {
    this.items.set([]);
    this.nextCursor.set(null);
    this.fetch(undefined);
  }

  loadMore(): void {
    const cursor = this.nextCursor();
    if (cursor !== null && !this.loading()) this.fetch(cursor);
  }

  private fetch(cursor: string | undefined): void {
    this.loading.set(true);
    this.error.set('');
    this.api
      .listPromotionRequests({ status: 'PENDING', cursor, limit: PAGE_LIMIT })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (page) => {
          this.items.set(cursor === undefined ? page.items : [...this.items(), ...page.items]);
          this.nextCursor.set(page.page?.hasMore ? page.page.nextCursor : null);
          this.loading.set(false);
        },
        error: (err: unknown) => {
          this.error.set(errorMessage(err));
          this.loading.set(false);
        },
      });
  }

  run(req: DecisionRequest): void {
    if (this.busyId() !== null) return;
    this.busyId.set(req.id);
    this.notice.set(null);
    const call = req.decision === 'approve' ? this.api.approvePromotionRequest(req.id, { note: req.note }) : this.api.rejectPromotionRequest(req.id, { note: req.note });
    call.pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: () => {
        this.busyId.set(null);
        this.notice.set(
          req.decision === 'approve'
            ? { tone: 'ok', title: this.s['adminGovernance.requests.approved.title'], body: aat('adminGovernance.requests.approved.message', { name: req.name, to: req.toRole }) }
            : { tone: 'ok', title: this.s['adminGovernance.requests.rejected.title'], body: this.s['adminGovernance.requests.rejected.message'] },
        );
        this.reload();
      },
      error: (err: unknown) => {
        this.busyId.set(null);
        this.notice.set({ tone: 'danger', title: this.s['adminGovernance.requests.failed.title'], body: decisionErrorMessage(err) });
        // A 409 means the row changed under us; re-read so the card goes away or updates.
        this.reload();
      },
    });
  }
}
