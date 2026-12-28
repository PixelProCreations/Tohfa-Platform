/**
 * Stock Movement (mobile M3S15) as a dialog over the Ledger tab: one append-only ledger row (BR-37).
 * Like the mobile screen it draws the row that was opened and asks the server for nothing more. The
 * movement status, storage rack / shelf, evidence photos and timeline steps of the mobile design
 * have no API field, so they are not drawn.
 */
import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, EventEmitter, HostListener, Input, Output, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { RbacService } from '../../core/rbac.service';
import { kgText, signedKgText } from './stock-tabs.format';
import { formatDateTime, shortRef, type LedgerRow } from './stock-tabs.logic';
import { STOCK_TABS_STRINGS as S } from './stock-tabs.strings';
import { STOCK_TABS_STYLES } from './stock-tabs.styles';
import { STOCK_CODES } from './stock-verification.logic';

@Component({
  selector: 'tohfa-stock-movement-detail',
  standalone: true,
  imports: [CommonModule, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [
    STOCK_TABS_STYLES,
    `
      .tohfa-dialog { max-height: 90vh; overflow-y: auto; }
      .flow { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: var(--space-8); margin-bottom: var(--space-14); }
      .flow div {
        display: flex; flex-direction: column; align-items: center; gap: var(--space-4);
        padding: var(--space-10); border: var(--border-card); border-radius: var(--r-md); font-weight: var(--fw-xbold);
      }
      .flow small { font-size: var(--fs-badge); font-weight: var(--fw-semi); color: var(--tohfa-slate); }
      .flow .in { color: var(--ok); }
      .flow .out { color: var(--err); }
      dl { display: grid; grid-template-columns: auto minmax(0, 1fr); gap: var(--space-8) var(--space-16); margin: 0; font-size: var(--fs-dense); }
      dt { color: var(--tohfa-slate); }
      dd { margin: 0; font-weight: var(--fw-bold); text-align: right; overflow-wrap: anywhere; }
      .links { display: flex; flex-wrap: wrap; justify-content: flex-end; gap: var(--space-10); margin-top: var(--space-18); }
    `,
  ],
  template: `
    <div class="tohfa-dialog-scrim" (click)="closed.emit()">
      <div class="tohfa-dialog" role="dialog" aria-modal="true" aria-labelledby="mv-title" (click)="$event.stopPropagation()">
        <div class="card-head">
          <h2 class="card-title grow" id="mv-title">{{ S.MOVEMENT_TITLE }}</h2>
          <span class="pill" [ngClass]="row.direction === 'IN' ? 'ok' : row.direction === 'OUT' ? 'err' : 'amber'">{{ S.movement(row.txnType) }}</span>
        </div>
        <div class="flow" role="group" [attr.aria-label]="S.QUANTITY_MOVEMENT">
          <div>{{ kg(row.beforeGrams) }}<small>{{ S.BEFORE }}</small></div>
          <div [class.in]="row.direction === 'IN'" [class.out]="row.direction === 'OUT'">{{ signed(row.deltaGrams) }}<small>{{ S.MOVEMENT }}</small></div>
          <div>{{ kg(row.balanceGrams) }}<small>{{ S.AFTER }}</small></div>
        </div>
        <dl>
          <dt>{{ S.MOVEMENT_ID }}</dt><dd>{{ short(row.id) }}</dd>
          <dt>{{ S.COL_DATE_TIME }}</dt><dd>{{ when(row.performedAt) }}</dd>
          <dt>{{ S.WAREHOUSE }}</dt><dd>{{ warehouseName || S.NONE }}</dd>
          <dt>{{ S.PRODUCT }}</dt><dd>{{ row.cropName ?? S.NONE }}</dd>
          <dt>{{ S.GRADE }}</dt><dd>{{ S.grade(row.grade) }}</dd>
          <dt>{{ S.BATCH }}</dt><dd>{{ row.batchCode ?? S.NONE }}</dd>
          <dt>{{ S.STORAGE_LOCATION }}</dt><dd>{{ row.storageLocation ?? S.NONE }}</dd>
          <dt>{{ S.COL_REFERENCE }}</dt><dd>{{ row.ref ? S.ref(row.ref) : S.NONE }}</dd>
          <dt>{{ S.RECORDED_BY }}</dt><dd>{{ row.createdByName ?? S.NONE }}</dd>
          <ng-container *ngIf="row.approvedByName"><dt>{{ S.APPROVED_BY }}</dt><dd>{{ row.approvedByName }}</dd></ng-container>
          <dt>{{ S.REMARKS }}</dt><dd>{{ row.remarks ?? S.NONE }}</dd>
        </dl>
        <div class="links">
          <a *ngIf="canBatch" class="tohfa-btn btn-outline" [routerLink]="['/inventory/batches', row.batchId]">{{ S.VIEW_BATCH }}</a>
          <a *ngIf="canAdjustment && row.adjustmentId" class="tohfa-btn btn-outline" [routerLink]="['/inventory/adjustments', row.adjustmentId]">{{ S.VIEW_ADJUSTMENT }}</a>
          <a class="tohfa-btn btn-outline" routerLink="/inventory/stock" [queryParams]="{ tab: 'ledger', batchId: row.batchId }" (click)="closed.emit()">{{ S.VIEW_BATCH_LEDGER }}</a>
          <button type="button" class="tohfa-btn btn-plain" (click)="closed.emit()">{{ S.CLOSE }}</button>
        </div>
      </div>
    </div>
  `,
})
export class StockMovementDetailComponent {
  private readonly rbac = inject(RbacService);

  @Input({ required: true }) row!: LedgerRow;
  @Input() warehouseName = '';
  @Output() readonly closed = new EventEmitter<void>();

  readonly S = S;
  readonly kg = kgText;
  readonly signed = signedKgText;
  readonly short = shortRef;
  readonly when = formatDateTime;
  readonly canBatch = this.rbac.can('inventory.batch.view');
  readonly canAdjustment = this.rbac.can(STOCK_CODES.adjustmentCreate);

  @HostListener('document:keydown.escape')
  onEscape(): void {
    this.closed.emit();
  }
}
