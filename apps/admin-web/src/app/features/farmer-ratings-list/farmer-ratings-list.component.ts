/**
 * Farmers Management → Farmer Ratings (list). Rows come from GET /v1/admin/farmers (see
 * farmer-ratings-list.service.ts), the directory the Super Admin mobile app reads.
 * "View" opens the existing per-farmer rating screen (/farmers/:id/rating).
 */
import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import {
  DataTableCellDirective,
  DataTableComponent,
  type Column,
  type Row,
} from '../../shared/data-table/data-table.component';
import { RbacService } from '../../core/rbac.service';
import { RATINGS_LIST_PERMISSION, type FarmerRatingRow } from './farmer-ratings-list.logic';
import { FarmerRatingsListService } from './farmer-ratings-list.service';
import { FARMER_RATINGS_LIST_STRINGS as S } from './farmer-ratings-list.strings';

@Component({
  selector: 'tohfa-farmer-ratings-list',
  standalone: true,
  imports: [CommonModule, RouterLink, DataTableComponent, DataTableCellDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [
    `
      :host {
        display: flex;
        flex-direction: column;
        gap: var(--space-18);
        font-family: var(--font);
        color: var(--tohfa-ink);
      }
      .icon {
        font-size: var(--icon-btn);
      }
      .back-link {
        display: inline-flex;
        align-items: center;
        align-self: flex-start;
        gap: var(--space-6);
        min-height: 36px;
        padding: 4px 12px;
        border: 1px solid var(--tohfa-border);
        border-radius: var(--r-pill);
        background: var(--tohfa-surface);
        font-size: var(--fs-dense);
        font-weight: var(--fw-bold);
        color: var(--tohfa-ink);
        text-decoration: none;
      }
      .back-link:hover {
        border-color: var(--tohfa-amber);
        background: var(--tohfa-amber-tint);
        color: var(--tohfa-amber);
      }
      .back-link:focus-visible {
        outline: none;
        box-shadow: var(--tohfa-focus-ring);
      }
      .page-title {
        margin: 0;
        font-size: var(--fs-title);
        font-weight: var(--fw-xbold);
        line-height: 1.2;
      }
      .view-link {
        color: var(--tohfa-amber);
        font-size: var(--fs-dense);
        font-weight: var(--fw-semi);
        text-decoration: none;
      }
      .view-link:hover {
        text-decoration: underline;
      }
      .table-wrap {
        background: var(--tohfa-surface);
        border: var(--border-card);
        border-radius: var(--r-card);
        overflow: hidden;
      }
      .table-wrap ::ng-deep .table-card {
        border: none;
        border-radius: 0;
      }
    `,
  ],
  template: `
    <a class="back-link" routerLink="/farmers">
      <span class="material-symbols-outlined icon" aria-hidden="true">arrow_back</span>Back
    </a>

    <h1 class="page-title">{{ S.TITLE }}</h1>

    <p class="tohfa-banner tohfa-banner-danger" *ngIf="!canView()" role="alert">{{ S.NO_ACCESS }}</p>
    <p class="tohfa-banner tohfa-banner-info" *ngIf="loading()" role="status">{{ S.LOADING }}</p>
    <ng-container *ngIf="loadError()">
      <p class="tohfa-banner tohfa-banner-danger" role="alert">{{ S.LOAD_ERROR }}</p>
      <div><button type="button" class="tohfa-btn tohfa-btn-secondary" (click)="load()">{{ S.RETRY }}</button></div>
    </ng-container>

    <div class="table-wrap">
      <tohfa-data-table
        [columns]="columns"
        [rows]="rows()"
        [total]="rows().length"
        [page]="1"
        [pageSize]="rows().length || 1"
        [emptyMessage]="S.EMPTY"
      >
        <ng-template tohfaCell="rating" let-row>{{ ratingText(row) }}</ng-template>
        <ng-template tohfaCell="tier" let-row>
          <span class="tohfa-badge tohfa-badge-{{ tierTone(row) }}">{{ tierText(row) }}</span>
        </ng-template>
        <ng-template tohfaCell="actions" let-row>
          <a
            class="view-link"
            [routerLink]="['/farmers', asRow(row).id, 'rating']"
            [attr.aria-label]="S.viewLabel(asRow(row).name)"
            >{{ S.ACTION_VIEW }}</a
          >
        </ng-template>
      </tohfa-data-table>
    </div>
  `,
})
export class FarmerRatingsListComponent {
  readonly S = S;

  readonly columns: readonly Column[] = [
    { key: 'farmerCode', header: S.COL_ID },
    { key: 'name', header: S.COL_NAME },
    { key: 'zone', header: S.COL_ZONE },
    { key: 'rating', header: S.COL_RATING },
    { key: 'tier', header: S.COL_TIER },
    { key: 'actions', header: S.COL_ACTIONS },
  ];

  private readonly service = inject(FarmerRatingsListService);
  private readonly rbac = inject(RbacService);
  private readonly destroyRef = inject(DestroyRef);

  // UI courtesy only; the API re-checks `farmer.profile.view_all`.
  readonly canView = (): boolean => this.rbac.can(RATINGS_LIST_PERMISSION);
  readonly rows = signal<readonly Row[]>([]);
  readonly loading = signal(false);
  readonly loadError = signal(false);

  constructor() {
    this.load();
  }

  load(): void {
    if (!this.canView()) return;
    this.loading.set(true);
    this.loadError.set(false);
    this.service
      .list()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (list) => {
          this.rows.set(list.map((r) => ({ ...r, actions: null })));
          this.loading.set(false);
        },
        error: () => {
          this.loading.set(false);
          this.loadError.set(true);
        },
      });
  }

  asRow(row: Row): FarmerRatingRow {
    return row as unknown as FarmerRatingRow;
  }

  ratingText(row: Row): string {
    const r = this.asRow(row).rating;
    return r === null ? S.NO_RATING : S.rating(r);
  }

  tierText(row: Row): string {
    return this.asRow(row).tier ?? S.TIER_NONE;
  }

  tierTone(row: Row): string {
    return this.asRow(row).tier === null ? 'neutral' : 'amber';
  }
}
