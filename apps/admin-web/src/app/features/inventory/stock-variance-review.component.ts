/**
 * Variance Review (mobile M3S12, BR-107) for one count, shown inside the Verify tab for
 * `?verificationId=`: what the server snapshotted, what was counted and the variance.
 *
 * "Raise Adjustment" hands a RECORDED count's variance to the adjustment workflow (a PENDING
 * COUNT_CORRECTION); stock moves only when another admin approves it (BR-37). It needs
 * `inventory.stock_adjustment.create`, not the count permission. The count is read again after every
 * attempt, so an unanswered request never raises the variance twice.
 */
import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, Input, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { firstValueFrom, type Subscription } from 'rxjs';
import { RbacService } from '../../core/rbac.service';
import { errorMessage } from '../customers/customers.logic';
import { kgText, signedKgText } from './stock-tabs.format';
import { formatDateTime, shortRef, type StockWarehouse } from './stock-tabs.logic';
import { STOCK_TABS_STRINGS as S } from './stock-tabs.strings';
import { STOCK_TABS_STYLES } from './stock-tabs.styles';
import {
  STOCK_CODES,
  canRaiseAdjustment,
  createAttemptKeys,
  isNotFound,
  performRaise,
  toVerificationRow,
  type VerificationDisplay,
  type VerificationDto,
} from './stock-verification.logic';
import { StockVerificationService } from './stock-verification.service';

export const VERIFICATION_TONE: Readonly<Record<VerificationDisplay, string>> = {
  PENDING_REVIEW: 'warn',
  MATCHED: 'ok',
  COMPLETED: 'ok',
  REJECTED: 'err',
  DISPUTED: 'err',
};

@Component({
  selector: 'tohfa-stock-variance-review',
  standalone: true,
  imports: [CommonModule, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [
    STOCK_TABS_STYLES,
    `
      :host { display: flex; flex-direction: column; gap: var(--space-16); }
      dl { display: grid; grid-template-columns: repeat(auto-fit, minmax(calc(var(--space-32) * 5), 1fr)); gap: var(--space-14); margin: 0; }
      dt { font-size: var(--fs-cap); color: var(--tohfa-slate); }
      dd { margin: var(--space-4) 0 0; font-weight: var(--fw-bold); overflow-wrap: anywhere; }
      .compare { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: var(--space-10); margin-bottom: var(--space-14); }
      .box {
        display: flex; flex-direction: column; align-items: center; gap: var(--space-4);
        padding: var(--space-14) var(--space-6); border: var(--border-card); border-radius: var(--r-md);
        font-size: var(--fs-card); font-weight: var(--fw-xbold);
      }
      .box small { font-size: var(--fs-badge); font-weight: var(--fw-bold); color: var(--tohfa-slate); }
      .box.neg, .box.neg small { color: var(--err); }
      .box.neg { background: var(--err-bg); border-color: var(--err-bd); }
      .box.pos, .box.pos small { color: var(--ok); }
      .box.pos { background: var(--ok-bg); border-color: var(--ok-bd); }
      .actions-row { display: flex; flex-wrap: wrap; justify-content: flex-end; gap: var(--space-12); }
    `,
  ],
  template: `
    <p class="card state" role="status" *ngIf="loading() && row() === null">{{ S.LOADING }}</p>
    <section class="card state" *ngIf="notFound()">{{ S.COUNT_NOT_FOUND }}</section>
    <div class="tohfa-banner tohfa-banner-danger" role="alert" *ngIf="loadError() as message">
      <span class="grow">{{ message }}</span>
      <button type="button" class="tohfa-btn btn-plain" (click)="load()">{{ S.RETRY }}</button>
    </div>
    <p class="tohfa-banner tohfa-banner-danger" role="alert" *ngIf="actionError() as message">{{ message }}</p>

    <ng-container *ngIf="row() as r">
      <section class="card">
        <div class="card-head">
          <h2 class="card-title grow"><span class="material-symbols-outlined" aria-hidden="true">balance</span>{{ S.REVIEW_TITLE }}</h2>
          <span class="pill" [ngClass]="tone(r.display)">{{ S.verification(r.display) }}</span>
        </div>
        <dl>
          <div><dt>{{ S.BATCH }}</dt><dd>{{ r.batchCode }}</dd></div>
          <div><dt>{{ S.PRODUCT }}</dt><dd>{{ r.cropName ?? S.NONE }}</dd></div>
          <div><dt>{{ S.GRADE }}</dt><dd>{{ S.grade(r.grade) }}</dd></div>
          <div><dt>{{ S.WAREHOUSE }}</dt><dd>{{ warehouseName() }}</dd></div>
          <div><dt>{{ S.COUNTED_AT }}</dt><dd>{{ when(r.verifiedAt) }}</dd></div>
          <div><dt>{{ S.REFERENCE }}</dt><dd>{{ short(r.id) }}</dd></div>
        </dl>
      </section>

      <section class="card">
        <h2 class="card-title card-head">{{ S.COUNT_RESULT }}</h2>
        <div class="compare">
          <div class="box">{{ kg(r.systemGrams) }}<small>{{ S.SYSTEM }}</small></div>
          <div class="box">{{ kg(r.countedGrams) }}<small>{{ S.PHYSICAL }}</small></div>
          <div class="box" [class.neg]="(r.varianceGrams ?? 0) < 0" [class.pos]="(r.varianceGrams ?? 0) > 0">{{ signed(r.varianceGrams) }}<small>{{ S.VARIANCE }}</small></div>
        </div>
        <p *ngIf="r.notes"><strong>{{ S.NOTES }}:</strong> {{ r.notes }}</p>
        <p class="tohfa-banner tohfa-banner-success" *ngIf="r.varianceGrams === 0">{{ S.REVIEW_MATCHED }}</p>
        <p class="tohfa-banner tohfa-banner-info" *ngIf="r.adjustmentId !== null">{{ S.reviewRaised(r.adjustmentStatus) }}</p>
        <p class="tohfa-banner tohfa-banner-warning" *ngIf="r.varianceGrams !== 0 && r.adjustmentId === null">{{ S.REVIEW_LEDGER_NOTE }}</p>
      </section>
    </ng-container>

    <div class="actions-row">
      <a class="tohfa-btn btn-plain" routerLink="/inventory/stock" [queryParams]="{ tab: 'verify' }">{{ S.BACK_TO_COUNTS }}</a>
      <a *ngIf="canAdjustment && row()?.adjustmentId as adjustmentId" class="tohfa-btn btn-outline" [routerLink]="['/inventory/adjustments', adjustmentId]">{{ S.VIEW_ADJUSTMENT }}</a>
      <button *ngIf="offerRaise()" type="button" class="tohfa-btn tohfa-btn-primary" [disabled]="raising()" (click)="confirming.set(true)">
        {{ raising() ? S.RAISING : S.RAISE }}
      </button>
    </div>

    <div class="tohfa-dialog-scrim" *ngIf="confirming()">
      <div class="tohfa-dialog" role="alertdialog" aria-modal="true" aria-labelledby="vr-confirm" aria-describedby="vr-confirm-body">
        <h2 class="card-title" id="vr-confirm">{{ S.RAISE_CONFIRM_TITLE }}</h2>
        <p id="vr-confirm-body">{{ S.raiseConfirmBody(signed(row()?.varianceGrams)) }}</p>
        <div class="actions-row">
          <button type="button" class="tohfa-btn btn-plain" (click)="confirming.set(false)">{{ S.KEEP }}</button>
          <button type="button" class="tohfa-btn tohfa-btn-primary" (click)="raise()">{{ S.RAISE }}</button>
        </div>
      </div>
    </div>
  `,
})
export class StockVarianceReviewComponent {
  private readonly api = inject(StockVerificationService);
  private readonly rbac = inject(RbacService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly keys = createAttemptKeys(() => crypto.randomUUID());

  @Input({ required: true }) set verificationId(id: string) {
    if (id === this.id()) return;
    this.id.set(id);
    this.count.set(null);
    this.cropName.set(null);
    this.actionError.set(null);
    this.confirming.set(false);
    this.unknown = false;
    this.load();
  }
  @Input() set warehouses(list: readonly StockWarehouse[]) {
    this.warehouseNames.set(new Map(list.map((w) => [w.id, w.name])));
  }

  readonly S = S;
  readonly kg = kgText;
  readonly signed = signedKgText;
  readonly when = formatDateTime;
  readonly short = shortRef;
  readonly canAdjustment = this.rbac.can(STOCK_CODES.adjustmentCreate);

  private readonly id = signal('');
  private readonly warehouseNames = signal<ReadonlyMap<string, string>>(new Map());
  private readonly count = signal<VerificationDto | null>(null);
  /** A count carries no crop name; its batch does. */
  private readonly cropName = signal<string | null>(null);
  readonly loading = signal(false);
  readonly notFound = signal(false);
  readonly loadError = signal<string | null>(null);
  readonly actionError = signal<string | null>(null);
  readonly confirming = signal(false);
  readonly raising = signal(false);
  private unknown = false;
  private request: Subscription | null = null;

  readonly row = computed(() => {
    const count = this.count();
    const name = this.cropName();
    return count === null ? null : toVerificationRow(count, name === null ? new Map() : new Map([[count.cropId, name]]));
  });
  readonly warehouseName = computed(() => this.warehouseNames().get(this.count()?.warehouseId ?? '') ?? S.NONE);
  readonly offerRaise = computed(() => {
    const row = this.row();
    return row !== null && canRaiseAdjustment((code) => this.rbac.can(code), row);
  });

  load(): void {
    this.request?.unsubscribe();
    this.loading.set(true);
    this.notFound.set(false);
    this.loadError.set(null);
    this.request = this.api
      .get(this.id())
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (count) => {
          this.count.set(count);
          this.loading.set(false);
          this.loadCropName(count);
        },
        error: (err: unknown) => {
          this.loading.set(false);
          if (isNotFound(err)) this.notFound.set(true);
          else this.loadError.set(errorMessage(err));
        },
      });
  }

  private loadCropName(count: VerificationDto): void {
    if (!this.rbac.can('inventory.batch.view')) return;
    this.api
      .getBatch(count.batchId)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (batch) => {
          if (this.id() === count.id) this.cropName.set(batch.cropName ?? null);
        },
        // Only the name is lost; the count itself is shown.
        error: () => undefined,
      });
  }

  async raise(): Promise<void> {
    const id = this.id();
    if (this.raising()) return;
    this.confirming.set(false);
    this.actionError.set(null);
    this.raising.set(true);
    const slot = `raise:${id}`;
    const outcome = await performRaise(
      { unknown: this.unknown },
      {
        post: () => firstValueFrom(this.api.raiseAdjustment(id, this.keys.keyFor(slot, {}))),
        current: () => firstValueFrom(this.api.get(id)),
      },
    );
    this.raising.set(false);
    if (outcome.kind === 'done') this.keys.reset(slot);
    if (this.id() !== id) return;
    if (outcome.kind === 'failed') {
      this.unknown = outcome.unknown;
      this.actionError.set(outcome.message);
    } else {
      this.unknown = false;
      if (outcome.count === null) this.load();
      else this.count.set(outcome.count);
    }
  }

  tone(d: VerificationDisplay): string {
    return VERIFICATION_TONE[d];
  }
}
