/**
 * One payout batch and one payout inside it (the two detail screens of mobile PayoutBatchListScreen). Mobile's
 * transaction page is drawn with invented facts (a settled status, grades, a bank timeline); here the same rows carry
 * what the server says, or a dash.
 */
import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { NO_VALUE } from '../audits/audits-dates.logic';
import { Resource } from '../produce/produce.resource';
import { FIN_PARTS, FIN_STYLES, type FinanceRecord } from './finance-parts.component';
import { batchRow, memberRow } from './finance-payouts.logic';
import { FinanceNav } from './finance.nav';
import { FinanceService } from './finance.service';
import { ft, type FinanceStringKey } from './finance.strings';
import type { PayoutBatchDetailDto } from './finance.types';

const row = (id: string, label: FinanceStringKey, value: string = NO_VALUE): { id: string; label: string; value: string } => ({ id, label: ft(label), value });

@Component({
  selector: 'tohfa-fin-batch',
  standalone: true,
  imports: [...FIN_PARTS],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: FIN_STYLES,
  template: `
    <tohfa-fin-header [title]="t('finance.web.batch.title')" [subtitle]="t('finance.web.batch.subtitle')"></tohfa-fin-header>
    @if (id === undefined) {
      <tohfa-pr-empty [title]="t('finance.web.batches.empty')"></tohfa-pr-empty>
    } @else if (summary() === null) {
      <tohfa-pr-gate [ready]="false" [error]="batch.error()" (retry)="batch.reload()"></tohfa-pr-gate>
    } @else {
      <section class="card">
        <div class="row-between">
          <h2 class="section-title">{{ t('finance.web.batch.summary') }}</h2>
          <tohfa-fin-badge [label]="status()" [tone]="summary()?.tone ?? 'muted'"></tohfa-fin-badge>
        </div>
        <tohfa-fin-rows [rows]="rows()"></tohfa-fin-rows>
      </section>
      <p class="ck-note ck-note-info">{{ progress() }}</p>
      <div class="row-between">
        <h2 class="section-title">{{ t('finance.web.batch.farmers') }}</h2>
        <span class="caption">{{ t('finance.web.batch.payouts', { count: members().length }) }}</span>
      </div>
      <tohfa-fin-records [rows]="records()" (opened)="nav.go({ view: 'batch-payout', id: id, item: $event })"></tohfa-fin-records>
    }
  `,
})
export class FinanceBatchComponent {
  private readonly api = inject(FinanceService);
  readonly nav = inject(FinanceNav);
  readonly t = ft;
  readonly id = this.nav.target().id;
  readonly batch = new Resource<PayoutBatchDetailDto>();

  readonly summary = computed(() => {
    const b = this.batch.data();
    return b === undefined ? null : batchRow(b);
  });
  readonly status = computed(() => {
    const s = this.summary();
    return s === null ? NO_VALUE : ft(`finance.web.batches.status.${s.status}`);
  });
  readonly members = computed(() => (this.batch.data()?.payouts ?? []).map(memberRow));
  private readonly done = computed(() => this.members().filter((m) => m.completed).length);
  readonly rows = computed(() => {
    const s = this.summary();
    if (s === null) return [];
    return [
      row('batchId', 'finance.web.batch.id', s.code),
      row('submitted', 'finance.web.batch.submitted', s.submitted),
      row('selected', 'finance.web.batch.selected', s.farmers),
      { ...row('payable', 'finance.web.batch.payable', s.amount), total: true },
      row('requiresApproval', 'finance.web.batch.requiresApproval'),
      row('direct', 'finance.web.batch.direct'),
      row('completed', 'finance.web.batches.status.Completed', String(this.done())),
      row('failed', 'finance.web.batches.status.Failed', String(this.members().filter((m) => m.failed).length)),
    ];
  });
  readonly progress = computed(() => {
    const total = this.members().length;
    const done = this.done();
    return total > 0 && done === total ? ft('finance.web.batch.allDone', { total }) : ft('finance.web.batch.someDone', { done, total });
  });
  readonly records = computed<FinanceRecord[]>(() =>
    this.members().map((m) => ({ id: m.id, title: m.farmer, status: m.status, tone: m.tone, amount: m.amount, lines: [m.number, `${m.mode} · ${m.date}`] })),
  );

  constructor() {
    const id = this.id;
    if (id !== undefined) this.batch.load(id, () => this.api.batch(id));
  }
}

@Component({
  selector: 'tohfa-fin-batch-payout',
  standalone: true,
  imports: [...FIN_PARTS],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: FIN_STYLES,
  template: `
    <tohfa-fin-header [title]="t('finance.web.member.title')" [subtitle]="t('finance.web.member.subtitle')"></tohfa-fin-header>
    @if (member(); as m) {
      <section class="card">
        <div class="row-between">
          <h2 class="section-title">{{ t('finance.web.member.status') }}</h2>
          <tohfa-fin-badge [label]="m.status" [tone]="m.tone"></tohfa-fin-badge>
        </div>
      </section>
      <div class="grid-2">
        @for (section of sections(); track section.title) {
          <section class="card">
            <h2 class="section-title">{{ section.title }}</h2>
            <tohfa-fin-rows [rows]="section.rows"></tohfa-fin-rows>
          </section>
        }
      </div>
    } @else if (batch.data() !== undefined || target.id === undefined) {
      <tohfa-pr-empty [title]="t('finance.web.payouts.empty')"></tohfa-pr-empty>
    } @else {
      <tohfa-pr-gate [ready]="false" [error]="batch.error()" (retry)="batch.reload()"></tohfa-pr-gate>
    }
  `,
})
export class FinanceBatchPayoutComponent {
  private readonly api = inject(FinanceService);
  readonly t = ft;
  readonly target = inject(FinanceNav).target();
  readonly batch = new Resource<PayoutBatchDetailDto>();

  readonly member = computed(() => {
    const dto = this.batch.data()?.payouts.find((p) => p.id === this.target.item);
    return dto === undefined ? null : memberRow(dto);
  });
  readonly sections = computed(() => {
    const m = this.member();
    if (m === null) return [];
    return [
      {
        title: ft('finance.web.member.transaction'),
        rows: [row('transactionNo', 'finance.web.member.transactionNo'), row('payoutRef', 'finance.web.member.payoutRef', m.number), row('settlementRef', 'finance.web.member.settlementRef'), row('settlementDate', 'finance.web.member.settlementDate')],
      },
      {
        title: ft('finance.web.member.details'),
        rows: [
          row('farmer', 'finance.web.member.farmer', m.farmer),
          row('order', 'finance.web.payout.order'),
          row('produce', 'finance.web.payout.produce'),
          row('quantity', 'finance.web.return.quantity'),
          row('grades', 'finance.web.member.grades'),
          row('unitPrice', 'finance.web.return.unitPrice'),
          row('purchaseValue', 'finance.web.payout.purchaseValue'),
        ],
      },
      {
        title: ft('finance.web.member.calculation'),
        rows: [row('accepted', 'finance.web.payout.accepted'), { ...row('net', 'finance.web.member.net', m.amount), total: true }],
      },
      {
        title: ft('finance.web.member.payment'),
        rows: [
          row('mode', 'finance.web.payout.method', m.mode),
          row('utr', 'finance.web.member.utr'),
          row('initiated', 'finance.web.member.initiated', m.date),
          row('paidOn', 'finance.web.member.paidOn'),
          row('settledDate', 'finance.web.member.settledDate'),
          row('reconciliation', 'finance.web.payout.reconciliation'),
        ],
      },
    ];
  });

  constructor() {
    const id = this.target.id;
    if (id !== undefined) this.batch.load(id, () => this.api.batch(id));
  }
}
