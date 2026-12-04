/**
 * The reusable admin data table.
 *
 * Every list screen in the console uses this: same paging controls, same empty
 * state, same column definition shape. Screens supply columns + rows; they do
 * not restyle the table.
 *
 * ```html
 * <tohfa-data-table
 *   [columns]="columns"
 *   [rows]="warehouses()"
 *   [total]="total()"
 *   [page]="page()"
 *   (pageChange)="page.set($event)">
 *   <!-- Optional: a custom cell for one column (badges, links, action icons). -->
 *   <ng-template tohfaCell="status" let-row>
 *     <span class="tohfa-badge tohfa-badge-success">{{ row.status }}</span>
 *   </ng-template>
 * </tohfa-data-table>
 * ```
 *
 * Paging works for both API styles in docs/openapi.yaml:
 * - offset paging: pass `total`; page buttons are derived from it.
 * - cursor paging (`PageMeta` without `total`): pass `total = null` and `hasMore`;
 *   the pager then only offers pages the caller can actually reach (the
 *   previous ones it holds cursors for, and the next one).
 */
import { CommonModule } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  ContentChildren,
  Directive,
  EventEmitter,
  HostBinding,
  Input,
  Output,
  TemplateRef,
  inject,
  type QueryList,
} from '@angular/core';

export type Row = Record<string, unknown>;

export interface Column<T extends Row = Row> {
  /** Property on the row. */
  key: keyof T & string;
  header: string;
  /** Optional formatter; defaults to String(value). Use for Money and dates. */
  format?: (value: unknown, row: T) => string;
  align?: 'left' | 'right';
  /**
   * Optional CSS width (a token expression, e.g. `calc(var(--space-32) * 4)`). Only applied when
   * the table sets `[fixedLayout]="true"`; other tables keep auto sizing.
   */
  width?: string;
}

/** Marks an `<ng-template>` as the cell renderer for the column whose key it names. */
@Directive({
  selector: 'ng-template[tohfaCell]',
  standalone: true,
})
export class DataTableCellDirective {
  @Input({ required: true }) tohfaCell = '';
  readonly template = inject<TemplateRef<{ $implicit: Row }>>(TemplateRef);
}

/** Marks an `<ng-template>` as the header renderer for the column whose key it names (e.g. a select-all checkbox). */
@Directive({
  selector: 'ng-template[tohfaHeader]',
  standalone: true,
})
export class DataTableHeaderDirective {
  @Input({ required: true }) tohfaHeader = '';
  readonly template = inject<TemplateRef<unknown>>(TemplateRef);
}

@Component({
  selector: 'tohfa-data-table',
  standalone: true,
  imports: [CommonModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [
    `
      :host {
        display: block;
      }
      .table-card {
        background: var(--tohfa-surface);
        border: var(--border-card);
        border-radius: var(--r-card);
        overflow: hidden;
      }
      .table-scroll {
        overflow-x: auto;
      }
      table {
        width: 100%;
        border-collapse: collapse;
      }
      /* Opt-in fixed layout: column widths come from Column.width, so every row lines up with the
         header regardless of what each cell holds; overflowing text is clipped with an ellipsis. */
      :host(.fixed-layout) table {
        table-layout: fixed;
      }
      :host(.fixed-layout) th,
      :host(.fixed-layout) td {
        overflow: hidden;
        text-overflow: ellipsis;
        vertical-align: middle;
      }
      /* Long header labels wrap (e.g. "Customer Type / Channel") instead of being clipped. */
      :host(.fixed-layout) th {
        white-space: normal;
      }
      th,
      td {
        padding: var(--space-14) var(--space-16);
        text-align: left;
        white-space: nowrap;
        font-family: var(--font);
      }
      th {
        background: var(--tohfa-page);
        border-bottom: var(--border-card);
        color: var(--tohfa-muted);
        font-size: var(--fs-table-header);
        font-weight: var(--fw-xbold);
        text-transform: uppercase;
        letter-spacing: 0.3px;
      }
      td {
        border-bottom: var(--border-divider);
        color: var(--tohfa-ink);
        font-size: var(--fs-cell);
      }
      tbody tr:hover td {
        background: var(--tohfa-page);
      }
      .right {
        text-align: right;
      }
      .empty {
        padding: var(--space-24);
        text-align: center;
        color: var(--tohfa-slate);
        font-size: var(--fs-cell);
      }
      .footer {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: var(--space-12);
        padding: var(--space-16);
        border-top: var(--border-divider);
        background: var(--tohfa-surface);
      }
      .range {
        color: var(--tohfa-slate);
        font-size: var(--fs-dense);
      }
      .pager {
        display: flex;
        align-items: center;
        gap: var(--space-6);
      }
      .pager button {
        box-sizing: border-box;
        min-width: 30px;
        height: 30px;
        padding: 0 var(--space-12);
        line-height: 1;
        border: var(--border-card);
        border-radius: var(--tohfa-radius-button);
        background: var(--tohfa-surface);
        color: var(--tohfa-slate);
        font-family: var(--font);
        font-size: var(--fs-dense);
        font-weight: var(--fw-medium);
        cursor: pointer;
      }
      .pager button:hover:not([disabled]):not(.active) {
        background: var(--tohfa-page);
        color: var(--tohfa-ink);
      }
      .pager button.active {
        background: var(--tohfa-amber);
        border-color: var(--tohfa-amber);
        color: var(--tohfa-neutral-white);
        font-weight: var(--fw-bold);
      }
      .pager button[disabled] {
        opacity: 0.4;
        cursor: not-allowed;
      }
      .pager button:focus-visible {
        outline: none;
        box-shadow: var(--tohfa-focus-ring);
      }

      /* Embedded: the table sits inside a card that already draws the frame (detail pages). */
      :host(.embedded) .table-card {
        border: none;
        border-radius: 0;
      }
      :host(.embedded) th {
        background: transparent;
        padding: var(--space-8) var(--space-6);
      }
      :host(.embedded) td {
        padding: var(--space-10) var(--space-6);
      }
      /* Tinted header row (inventory screens): amber-tint band instead of the page tone. */
      :host(.header-tint) th {
        background: var(--tohfa-amber-tint);
        border-bottom-color: var(--tohfa-amber-border);
      }
      :host(.detached-footer) .footer {
        padding: var(--space-14) 0 0;
        border-top: none;
        background: transparent;
      }
      /* Grouped footer: range on the left, actions + pager + end slot together on the right. */
      :host(.grouped-footer) .footer {
        justify-content: flex-end;
      }
      :host(.grouped-footer) .range {
        margin-right: auto;
      }
      .pager .ellipsis {
        color: var(--tohfa-slate);
        font-size: var(--fs-dense);
      }
      .pager .material-symbols-outlined {
        font-size: var(--icon-chevron);
      }
      .pager button.icon-btn {
        padding: 0;
      }

      :host(.embedded) th:first-child,
      :host(.embedded) td:first-child {
        padding-left: 0;
      }
    `,
  ],
  template: `
    <div class="table-card">
      <div class="table-scroll">
        <table>
          <colgroup *ngIf="fixedLayout">
            <col *ngFor="let column of columns" [style.width]="column.width ?? null" />
          </colgroup>
          <thead>
            <tr>
              <th *ngFor="let column of columns" [class.right]="column.align === 'right'">
                <ng-container *ngIf="headerTemplate(column.key) as htpl; else plainHeader">
                  <ng-container *ngTemplateOutlet="htpl"></ng-container>
                </ng-container>
                <ng-template #plainHeader>{{ column.header }}</ng-template>
              </th>
            </tr>
          </thead>
          <tbody>
            <tr *ngFor="let row of rows">
              <td *ngFor="let column of columns" [class.right]="column.align === 'right'">
                <ng-container *ngIf="cellTemplate(column.key) as tpl; else plain">
                  <ng-container *ngTemplateOutlet="tpl; context: { $implicit: row }"></ng-container>
                </ng-container>
                <ng-template #plain>{{ render(column, row) }}</ng-template>
              </td>
            </tr>
            <tr *ngIf="!rows || rows.length === 0">
              <td class="empty" [attr.colspan]="columns.length">{{ emptyMessage }}</td>
            </tr>
          </tbody>
        </table>
      </div>

      <ng-container *ngIf="showFooter && !detachedFooter">
        <ng-container *ngTemplateOutlet="footerTpl"></ng-container>
      </ng-container>
    </div>
    <ng-container *ngIf="showFooter && detachedFooter">
      <ng-container *ngTemplateOutlet="footerTpl"></ng-container>
    </ng-container>

    <ng-template #footerTpl>
      <div class="footer">
        <span class="range">{{ footerLabel || rangeLabel }}</span>
        <!-- Optional footer actions, e.g. <button tohfaTableFooter>…</button>, drawn before the pager. -->
        <ng-content select="[tohfaTableFooter]"></ng-content>
        <div class="pager" *ngIf="lastPage > 1 || alwaysShowPager">
          <button
            type="button"
            [class.icon-btn]="iconPager"
            [attr.aria-label]="iconPager ? prevLabel : null"
            [disabled]="page <= 1"
            (click)="goTo(page - 1)"
          >
            <span *ngIf="iconPager; else prevText" class="material-symbols-outlined" aria-hidden="true">chevron_left</span>
            <ng-template #prevText>{{ prevLabel }}</ng-template>
          </button>
          <button
            type="button"
            *ngFor="let p of pageWindow"
            [class.active]="p === page"
            [attr.aria-current]="p === page ? 'page' : null"
            (click)="goTo(p)"
          >
            {{ p }}
          </button>
          <ng-container *ngIf="showLastPage">
            <span class="ellipsis" *ngIf="lastPage - (pageWindow[pageWindow.length - 1] ?? 0) > 1" aria-hidden="true">…</span>
            <button type="button" (click)="goTo(lastPage)">{{ lastPage }}</button>
          </ng-container>
          <button
            type="button"
            [class.icon-btn]="iconPager"
            [attr.aria-label]="iconPager ? nextLabel : null"
            [disabled]="page >= lastPage"
            (click)="goTo(page + 1)"
          >
            <span *ngIf="iconPager; else nextText" class="material-symbols-outlined" aria-hidden="true">chevron_right</span>
            <ng-template #nextText>{{ nextLabel }}</ng-template>
          </button>
        </div>
        <!-- Optional trailing controls, e.g. <select tohfaTableFooterEnd> (rows per page), after the pager. -->
        <ng-content select="[tohfaTableFooterEnd]"></ng-content>
      </div>
    </ng-template>
  `,
})
export class DataTableComponent {
  @Input() columns: readonly Column[] = [];
  @Input() rows: readonly Row[] = [];
  /** Total matching rows. `null` when the API is cursor-paged and does not report one. */
  @Input() total: number | null = 0;
  @Input() page = 1;
  @Input() pageSize = 20;
  /** Cursor paging only: whether a next page exists (`PageMeta.hasMore`). */
  @Input() hasMore = false;
  @Input() emptyMessage = 'Nothing to show yet.';
  /** Overrides the default "first–last of total" footer text. */
  @Input() footerLabel = '';
  @Input() prevLabel = 'Previous';
  @Input() nextLabel = 'Next';
  /** Drop the table's own card frame and use compact cells, for a table inside a card. */
  @Input() @HostBinding('class.embedded') embedded = false;
  /** Amber-tint header band, as the inventory designs draw it. */
  @Input() @HostBinding('class.header-tint') headerTint = false;
  /** Chevron icons instead of the Previous / Next words (the labels become aria-labels). */
  @Input() iconPager = false;
  /** Keep the pager visible on a single page (the designs show `‹ 1 ›`). */
  @Input() alwaysShowPager = false;
  /**
   * How many page buttons to show. Null keeps the default window (current page ± 1). Offset
   * paging only: with cursor paging the window is still capped at the reachable next page.
   */
  @Input() pageWindowSize: number | null = null;
  /** Render the range + pager below the table card, on the page background (Stock Overview design). */
  @Input() @HostBinding('class.detached-footer') detachedFooter = false;
  /** Keep footer actions, pager and trailing controls together on the right (Stock List design). */
  @Input() @HostBinding('class.grouped-footer') groupedFooter = false;
  /** `table-layout: fixed` with a `<colgroup>` built from each column's `width` (opt-in). */
  @Input() @HostBinding('class.fixed-layout') fixedLayout = false;

  @Output() readonly pageChange = new EventEmitter<number>();

  @ContentChildren(DataTableCellDirective) cellTemplates?: QueryList<DataTableCellDirective>;
  @ContentChildren(DataTableHeaderDirective) headerTemplates?: QueryList<DataTableHeaderDirective>;

  /** Offset paging only: follow the page window with `…` and the last page (`1 2 3 4 5 … 36`). */
  @Input() ellipsisPager = false;

  get showLastPage(): boolean {
    const shownLast = this.pageWindow[this.pageWindow.length - 1] ?? 0;
    return this.ellipsisPager && this.total !== null && shownLast < this.lastPage;
  }

  headerTemplate(key: string): TemplateRef<unknown> | null {
    return this.headerTemplates?.find((h) => h.tohfaHeader === key)?.template ?? null;
  }

  get lastPage(): number {
    if (this.total === null) return this.hasMore ? this.page + 1 : this.page;
    return Math.max(1, Math.ceil(this.total / this.pageSize));
  }

  get showFooter(): boolean {
    return this.lastPage > 1 || this.footerLabel !== '' || this.alwaysShowPager;
  }

  /** The current page and its neighbours — every page in it is reachable in either paging mode. */
  get pageWindow(): number[] {
    let first = Math.max(1, this.page - 1);
    let last = Math.min(this.lastPage, this.page + 1);
    if (this.pageWindowSize !== null && this.pageWindowSize > 0) {
      // A window of N pages centred on the current one, slid back inside 1..lastPage.
      first = Math.max(1, Math.min(this.page - Math.floor(this.pageWindowSize / 2), this.lastPage - this.pageWindowSize + 1));
      last = Math.min(this.lastPage, first + this.pageWindowSize - 1);
    }
    const pages: number[] = [];
    for (let p = first; p <= last; p++) pages.push(p);
    return pages;
  }

  get rangeLabel(): string {
    const first = this.rows.length === 0 ? 0 : (this.page - 1) * this.pageSize + 1;
    if (this.total === null) return `${first}–${first + Math.max(0, this.rows.length - 1)}`;
    if (this.total === 0) return '0 of 0';
    const last = Math.min(this.page * this.pageSize, this.total);
    return `${first}–${last} of ${this.total}`;
  }

  cellTemplate(key: string): TemplateRef<{ $implicit: Row }> | null {
    return this.cellTemplates?.find((c) => c.tohfaCell === key)?.template ?? null;
  }

  render(column: Column, row: Row): string {
    const value = row[column.key];
    if (column.format !== undefined) return column.format(value, row);
    return value === null || value === undefined ? '—' : String(value);
  }

  goTo(page: number): void {
    if (page < 1 || page > this.lastPage || page === this.page) return;
    this.pageChange.emit(page);
  }
}
