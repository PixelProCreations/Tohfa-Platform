/**
 * What the Accounts & Finance views share while the module is open: the warehouse names, the money writes with their
 * Idempotency-Keys, and the invoice PDF opener. Provided by FinanceComponent, so everything is dropped on leaving.
 *
 * The writes live here and not in a view: leaving a failed form and coming back must replay the same key.
 */
import { DestroyRef, Injectable, computed, inject, signal } from '@angular/core';
import { EMPTY, expand, firstValueFrom, reduce } from 'rxjs';
import { RbacService } from '../../core/rbac.service';
import { NO_VALUE } from '../audits/audits-dates.logic';
import { KeyedWrite } from '../pricing/pricing.resource';
import { ProduceDialogs } from '../produce/produce-dialogs';
import { produceErrorText } from '../produce/produce.logic';
import { Resource } from '../produce/produce.resource';
import { PERM } from './finance-views.logic';
import { FinanceService } from './finance.service';
import { ft } from './finance.strings';
import type { ExpenseCategoryDto, WarehouseRef } from './finance.types';

/** The new tab has loaded the PDF by then. */
const REVOKE_AFTER_MS = 60_000;

@Injectable()
export class FinanceStore {
  private readonly api = inject(FinanceService);
  private readonly rbac = inject(RbacService);
  private readonly dialogs = inject(ProduceDialogs);

  readonly can = (code: string): boolean => this.rbac.can(code);

  readonly approval = new KeyedWrite();
  readonly rejection = new KeyedWrite();
  readonly expenseWrite = new KeyedWrite();
  readonly cashClose = new KeyedWrite();

  readonly warehouses = new Resource<readonly WarehouseRef[]>();
  readonly categories = new Resource<{ items: ExpenseCategoryDto[] }>();
  private readonly names = computed(() => new Map((this.warehouses.data() ?? []).map((w) => [w.id, w.name])));

  /** An invoice PDF is being fetched. */
  readonly opening = signal<string | null>(null);
  private readonly pdfUrls: string[] = [];

  constructor() {
    inject(DestroyRef).onDestroy(() => this.pdfUrls.forEach((url) => URL.revokeObjectURL(url)));
  }

  /** The list has its own permission; without it a warehouse shows as a dash. */
  loadWarehouses(): void {
    if (!this.can(PERM.warehouses)) return;
    this.warehouses.ensure('warehouses', () => {
      let page = 1;
      let seen = 0;
      return this.api.warehouses(page).pipe(
        expand((res) => {
          seen += res.items.length;
          return res.items.length === 0 || seen >= res.total ? EMPTY : this.api.warehouses((page += 1));
        }),
        reduce<{ items: WarehouseRef[] }, WarehouseRef[]>((all, res) => [...all, ...res.items], []),
      );
    });
  }

  loadCategories(): void {
    this.categories.ensure('categories', () => this.api.expenseCategories());
  }

  warehouseName(id: string | null): string {
    return (id === null ? undefined : this.names().get(id)) ?? NO_VALUE;
  }

  /** The tab is opened inside the click, or the popup blocker refuses it, and gets its address once the file is here. */
  async openInvoice(id: string): Promise<void> {
    if (this.opening() !== null) return;
    const failed = ft('wiringFinance.invoices.downloadErrorTitle');
    const tab = window.open('', '_blank');
    this.opening.set(id);
    try {
      const url = URL.createObjectURL(await firstValueFrom(this.api.invoicePdf(id)));
      this.pdfUrls.push(url);
      setTimeout(() => URL.revokeObjectURL(url), REVOKE_AFTER_MS);
      if (tab === null) {
        this.dialogs.notice(failed, ft('finance.web.popupBlocked'), 'error');
      } else {
        tab.opener = null;
        tab.location.href = url;
      }
    } catch (err) {
      tab?.close();
      this.dialogs.notice(failed, produceErrorText(err), 'error');
    } finally {
      this.opening.set(null);
    }
  }
}
