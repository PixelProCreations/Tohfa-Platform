/**
 * Farmer Records → Plant & Crops sub-tab content (everything below the sub-tab pills, which the
 * Farmer Records tab draws).
 *
 * UI ONLY. The admin API has no write endpoints for a farmer's crops, so the list renders the
 * placeholder dataset in `farmer-crops.mock.ts` and every action changes local state only:
 *   - Edit opens the Edit Crop page in place of the list (back arrow / Cancel / Save return to it).
 *   - Update Stage opens the Update Crop Growth Stage dialog and advances the crop's stage.
 *   - Record Harvest opens the Record Harvest dialog and closes the crop as Harvested.
 * "Plant a crop" and the filter button are deliberately inert — there are no designs for them yet.
 * Search filters locally, for convenience only.
 *
 * When the tab is integrated, the contracts go into docs/openapi.yaml, every route gets its own
 * `requirePermission` code in docs/rbac.json, and this component swaps the mock for service calls.
 */
import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, EventEmitter, Input, LOCALE_ID, Output, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { blankCropMaster } from '../farm-records/farm-records.logic';
import { FarmRecordsService } from '../farm-records/farm-records.service';
import { DialogFocusDirective } from './dialog-focus.directive';
import { FarmerCropsEditComponent, type EditCropResult } from './farmer-crops-edit.component';
import { FarmerCropsHarvestDialogComponent, type HarvestResult } from './farmer-crops-harvest-dialog.component';
import { CROP_STATUS_META, addDays, formatCropDay, stageSegments, type StageSegmentState } from './farmer-crops-shared';
import { FarmerCropsStageDialogComponent, type StageUpdateResult } from './farmer-crops-stage-dialog.component';
import { CROP_GRADE_OPTIONS, CROP_STAGES, CROPS_MOCK_TODAY, type CropGradeMock, type FarmCropStatusMock, type FarmerCropRecordMock } from './farmer-crops.mock';
import { FARMER_CROPS_STRINGS as S } from './farmer-crops-tab.strings';

type DialogState = { kind: 'harvest' | 'stage'; cropId: string } | { kind: 'plant' } | null;

let nextCropsId = 0;

@Component({
  selector: 'tohfa-farmer-crops-tab',
  standalone: true,
  imports: [CommonModule, FormsModule, DialogFocusDirective, FarmerCropsEditComponent, FarmerCropsHarvestDialogComponent, FarmerCropsStageDialogComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [
    `
      :host {
        display: block;
        font-family: var(--font);
        color: var(--tohfa-ink);
      }
      .page {
        display: flex;
        flex-direction: column;
        gap: var(--space-14);
      }
      .icon {
        font-size: var(--icon-btn);
      }

      /* ---------- Head ---------- */
      .head {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        justify-content: space-between;
        gap: var(--space-16);
      }
      .head-text {
        display: grid;
        grid-template-columns: auto minmax(0, 1fr);
        column-gap: var(--space-12);
        align-items: center;
      }
      .head-icon {
        grid-row: 1 / span 2;
        font-size: var(--icon-dialog-close);
        color: var(--tohfa-amber);
      }
      .title {
        margin: 0;
        font-size: var(--fs-page);
        font-weight: var(--fw-bold);
      }
      .subtitle {
        margin: var(--space-4) 0 0;
        font-size: var(--fs-dense);
        color: var(--tohfa-slate);
      }
      .tools {
        display: flex;
        flex: 1;
        justify-content: flex-end;
        align-items: center;
        gap: var(--space-12);
      }
      .search {
        position: relative;
        display: flex;
        flex: 0 1 calc(var(--space-32) * 12);
        align-items: center;
        min-width: 0;
      }
      .search-icon {
        position: absolute;
        left: var(--space-16);
        font-size: var(--icon-input);
        color: var(--tohfa-slate);
        pointer-events: none;
      }
      .search .tohfa-input {
        min-height: var(--tohfa-min-touch-target);
        padding-left: calc(var(--space-16) + var(--space-28));
        border-radius: var(--r-md);
      }
      .filter-btn {
        display: inline-flex;
        flex: none;
        align-items: center;
        justify-content: center;
        min-width: var(--tohfa-min-touch-target);
        min-height: var(--tohfa-min-touch-target);
        padding: 0;
        border: 1px solid var(--tohfa-border);
        border-radius: var(--r-md);
        background: var(--tohfa-surface);
        color: var(--tohfa-slate);
        cursor: pointer;
      }
      .filter-btn:hover,
      .filter-btn.active {
        color: var(--tohfa-amber);
        border-color: var(--tohfa-amber);
        background: var(--tohfa-amber-tint);
      }
      .filter-bar {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        justify-content: space-between;
        gap: var(--space-10);
        padding: var(--space-12) var(--space-16);
        border: var(--border-card);
        border-radius: var(--r-md);
        background: var(--tohfa-surface);
      }
      .filter-chips {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: var(--space-8);
      }
      .filter-label {
        font-size: var(--fs-cap);
        font-weight: var(--fw-bold);
        color: var(--tohfa-slate);
      }
      .filter-chip {
        min-height: 32px;
        padding: var(--space-4) var(--space-12);
        border: 1px solid var(--tohfa-border);
        border-radius: var(--r-pill);
        background: var(--tohfa-page);
        color: var(--tohfa-ink);
        font-size: var(--fs-cap);
        font-weight: var(--fw-bold);
        cursor: pointer;
      }
      .filter-chip.active {
        border-color: var(--tohfa-amber);
        background: var(--tohfa-amber);
        color: var(--tohfa-neutral-white);
      }
      .filter-clear {
        padding: var(--space-4) var(--space-10);
        border: none;
        background: none;
        color: var(--tohfa-amber);
        font-size: var(--fs-cap);
        font-weight: var(--fw-bold);
        cursor: pointer;
      }
      /* ---------- Inline Plant Crop modal ---------- */
      .pc-dialog {
        display: flex;
        flex-direction: column;
        width: min(560px, calc(100vw - 32px));
        max-height: calc(100vh - 48px);
        padding: 0;
        overflow: hidden;
      }
      .pc-head {
        display: flex;
        align-items: center;
        gap: var(--space-12);
        padding: var(--space-20) var(--space-24) var(--space-16);
        border-bottom: var(--border-divider);
      }
      .pc-head-icon {
        font-size: var(--icon-dialog-close);
        color: var(--tohfa-amber);
      }
      .pc-title {
        flex: 1;
        margin: 0;
        font-size: var(--fs-title-dialog);
        font-weight: var(--fw-xbold);
      }
      .pc-close {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        width: 36px;
        height: 36px;
        padding: 0;
        border: 1px solid var(--tohfa-border);
        border-radius: var(--r-sm);
        background: var(--tohfa-surface);
        color: var(--tohfa-ink);
        cursor: pointer;
      }
      .pc-body {
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: var(--space-14);
        padding: var(--space-20) var(--space-24);
        overflow-y: auto;
      }
      .pc-field {
        display: flex;
        flex-direction: column;
        gap: var(--space-6);
      }
      .pc-field.full {
        grid-column: 1 / -1;
      }
      .pc-label {
        font-size: var(--fs-dense);
        font-weight: var(--fw-bold);
      }
      .pc-req {
        color: var(--err);
      }
      .pc-foot {
        display: flex;
        justify-content: flex-end;
        gap: var(--space-12);
        padding: var(--space-14) var(--space-24) var(--space-20);
        border-top: var(--border-divider);
      }
      .filter-btn:focus-visible {
        outline: none;
        box-shadow: var(--tohfa-focus-ring);
      }
      .btn-add {
        flex: none;
        min-height: var(--tohfa-min-touch-target);
        border-radius: var(--tohfa-radius-button);
      }
      .count {
        margin: 0;
        font-size: var(--fs-dense);
        color: var(--tohfa-slate);
      }

      /* ---------- Crop cards ---------- */
      .crops {
        display: flex;
        flex-direction: column;
        gap: var(--space-14);
        margin: 0;
        padding: 0;
        list-style: none;
      }
      .crop {
        padding: var(--space-16) var(--space-18);
      }
      .row {
        display: grid;
        grid-template-columns: auto minmax(0, 1.6fr) minmax(0, 1.4fr) minmax(0, 1fr) auto;
        align-items: center;
        gap: var(--space-16);
      }
      .thumb {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        width: calc(var(--space-32) * 2);
        height: calc(var(--space-32) * 2);
        border: 1px solid var(--neutral-status-bd);
        border-radius: var(--r-sm);
        background: var(--neutral-status-bg);
        color: var(--tohfa-muted);
        overflow: hidden;
      }
      .thumb svg {
        width: 100%;
        height: 100%;
        display: block;
      }
      .ident {
        display: flex;
        flex-direction: column;
        gap: var(--space-4);
        min-width: 0;
      }
      .name {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: var(--space-10);
        margin: 0;
        font-size: var(--fs-card);
        font-weight: var(--fw-xbold);
      }
      .name .tohfa-badge {
        border-color: transparent;
      }
      .line {
        margin: 0;
        font-size: var(--fs-dense);
        color: var(--tohfa-slate);
      }
      .sep {
        margin: 0 var(--space-6);
      }
      .col-label {
        margin: 0 0 var(--space-4);
        font-size: var(--fs-dense);
        color: var(--tohfa-slate);
      }
      .col-value {
        margin: 0 0 var(--space-6);
        font-size: var(--fs-card);
        font-weight: var(--fw-xbold);
      }
      .bar {
        display: grid;
        grid-template-columns: repeat(7, minmax(0, 1fr));
        gap: var(--space-4);
        max-width: calc(var(--space-32) * 11);
      }
      .seg {
        height: var(--space-6);
        border-radius: var(--r-pill);
        background: var(--neutral-status-bg);
      }
      .seg.done {
        background: var(--ok);
      }
      .seg.current {
        background: var(--tohfa-amber);
      }
      .muted-cap {
        margin: 0;
        font-size: var(--fs-cap);
        color: var(--tohfa-muted);
      }
      .harvested-status {
        display: inline-flex;
        align-items: center;
        gap: var(--space-6);
        margin: 0;
        font-size: var(--fs-cell);
        font-weight: var(--fw-bold);
        color: var(--ok);
      }
      .chevron {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        min-width: var(--tohfa-min-touch-target);
        min-height: var(--tohfa-min-touch-target);
        padding: 0;
        border: none;
        border-radius: var(--r-sm);
        background: none;
        color: var(--tohfa-slate);
        cursor: pointer;
      }
      .chevron:hover {
        color: var(--tohfa-ink);
      }
      .chevron:focus-visible {
        outline: none;
        box-shadow: var(--tohfa-focus-ring);
      }
      .chevron .icon {
        font-size: var(--icon-chevron);
      }

      /* ---------- Expanded detail ---------- */
      .detail {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        justify-content: space-between;
        gap: var(--space-14);
        margin-top: var(--space-14);
        padding-top: var(--space-14);
        border-top: var(--border-divider);
      }
      .facts {
        display: flex;
        flex-direction: column;
        gap: var(--space-4);
        margin: 0;
        font-size: var(--fs-dense);
      }
      .facts div {
        display: flex;
        flex-wrap: wrap;
        align-items: baseline;
      }
      .facts dt {
        font-weight: var(--fw-bold);
      }
      .facts dd {
        margin: 0 0 0 var(--space-4);
        color: var(--tohfa-slate);
      }
      /* Visual "|" between the pairs on one line; dl groups may only hold dt / dd. */
      .facts dd:not(:last-child)::after {
        content: '|';
        margin: 0 var(--space-6);
        color: var(--tohfa-slate);
      }
      .actions {
        display: flex;
        flex-wrap: wrap;
        gap: var(--space-10);
      }
      .actions .tohfa-btn {
        min-height: var(--tohfa-min-touch-target);
        border-radius: var(--tohfa-radius-button);
      }
      .btn-harvest {
        padding: var(--space-8) var(--space-18);
        border: none;
        background: var(--ok);
        color: var(--tohfa-neutral-white);
        font-size: var(--fs-dense);
      }
      .btn-harvest:hover {
        opacity: 0.9;
      }
      .closed {
        margin: 0;
        font-size: var(--fs-dense);
        color: var(--tohfa-muted);
      }

      .empty {
        margin: 0;
        padding: var(--space-24);
        font-size: var(--fs-cell);
        color: var(--tohfa-slate);
        text-align: center;
      }

      @media (max-width: 980px) {
        .row {
          grid-template-columns: auto minmax(0, 1fr) auto;
        }
        .stage,
        .right {
          grid-column: 2 / 3;
        }
        .chevron {
          grid-row: 1;
          grid-column: 3;
        }
      }
      @media (max-width: 720px) {
        .tools {
          flex-wrap: wrap;
          justify-content: flex-start;
        }
        .search {
          flex-basis: 100%;
        }
      }
    `,
  ],
  template: `
    <tohfa-farmer-crops-edit
      *ngIf="editingCrop() as ec; else listView"
      [crop]="ec"
      (cancelled)="closeEdit()"
      (saved)="saveEdit($event)"
    ></tohfa-farmer-crops-edit>

    <ng-template #listView>
      <div class="page">
        <div class="head">
          <div class="head-text">
            <span class="material-symbols-outlined head-icon" aria-hidden="true">eco</span>
            <h2 class="title">{{ S.TITLE }}</h2>
            <p class="subtitle">{{ S.SUBTITLE }}</p>
          </div>
          <div class="tools">
            <div class="search" role="search">
              <span class="material-symbols-outlined search-icon" aria-hidden="true">search</span>
              <input
                type="search"
                class="tohfa-input"
                [attr.aria-label]="S.SEARCH_LABEL"
                [placeholder]="S.SEARCH_PLACEHOLDER"
                [value]="query()"
                (input)="query.set(valueOf($event))"
              />
            </div>
            <button
              type="button"
              class="filter-btn"
              [class.active]="filterOpen() || statusFilter() !== 'ALL'"
              [attr.aria-expanded]="filterOpen()"
              [attr.aria-label]="S.FILTERS_LABEL"
              [title]="S.FILTERS_LABEL"
              (click)="filterOpen.set(!filterOpen())"
            >
              <span class="material-symbols-outlined icon" aria-hidden="true">tune</span>
            </button>
            <button type="button" class="tohfa-btn tohfa-btn-primary-l btn-add" (click)="openPlantDialog()">
              <span class="material-symbols-outlined icon" aria-hidden="true">add</span>{{ S.BTN_PLANT_CROP }}
            </button>
          </div>
        </div>

        <div class="filter-bar" *ngIf="filterOpen()">
          <div class="filter-chips">
            <span class="filter-label">Status:</span>
            <button type="button" class="filter-chip" [class.active]="statusFilter() === 'ALL'" (click)="statusFilter.set('ALL')">All</button>
            <button type="button" class="filter-chip" [class.active]="statusFilter() === 'PLANNED'" (click)="statusFilter.set('PLANNED')">Planned</button>
            <button type="button" class="filter-chip" [class.active]="statusFilter() === 'GROWING'" (click)="statusFilter.set('GROWING')">Growing</button>
            <button type="button" class="filter-chip" [class.active]="statusFilter() === 'HARVESTED'" (click)="statusFilter.set('HARVESTED')">Harvested</button>
            <button type="button" class="filter-chip" [class.active]="statusFilter() === 'FAILED'" (click)="statusFilter.set('FAILED')">Failed</button>
          </div>
          <button *ngIf="statusFilter() !== 'ALL' || query().trim() !== ''" type="button" class="filter-clear" (click)="statusFilter.set('ALL'); query.set('')">
            Clear
          </button>
        </div>

        <p class="count" aria-live="polite">{{ S.cropCount(visibleCrops().length) }}</p>

        <ul class="crops" *ngIf="visibleCrops().length > 0; else noCrops">
          <li class="tohfa-card crop" *ngFor="let c of visibleCrops(); trackBy: trackCrop">
            <ng-container *ngIf="{ open: expandedId() === c.id, harvested: c.status === 'HARVESTED' } as v">
              <div class="row">
                <span class="thumb" role="img" [attr.aria-label]="S.PHOTO_ALT">
                  <ng-container [ngSwitch]="cropVisualKind(c.name)">
                    <svg *ngSwitchCase="'tomato'" viewBox="0 0 64 64" aria-hidden="true">
                      <rect width="64" height="64" fill="#edf4e8" />
                      <circle cx="24" cy="36" r="14" fill="#d93829" />
                      <circle cx="42" cy="32" r="12" fill="#e84b35" />
                      <circle cx="33" cy="44" r="11" fill="#c82d1f" />
                      <path d="M22 22 L25 16 L28 22 M40 20 L42 15 L44 20" stroke="#2d7a36" stroke-width="3" fill="none" />
                    </svg>
                    <svg *ngSwitchCase="'carrot'" viewBox="0 0 64 64" aria-hidden="true">
                      <rect width="64" height="64" fill="#eef4ea" />
                      <path d="M14 48 L42 22 L48 28 L18 52 Z" fill="#e87a24" />
                      <path d="M10 38 L36 16 L41 21 L14 42 Z" fill="#f39237" />
                      <path d="M40 20 Q48 12 52 16 Q46 22 44 26" stroke="#3c8d40" stroke-width="4" stroke-linecap="round" fill="none" />
                    </svg>
                    <svg *ngSwitchCase="'potato'" viewBox="0 0 64 64" aria-hidden="true">
                      <rect width="64" height="64" fill="#f5efe6" />
                      <ellipse cx="26" cy="38" rx="14" ry="10" fill="#c99c63" />
                      <ellipse cx="42" cy="32" rx="12" ry="9" fill="#b7864c" />
                      <circle cx="23" cy="36" r="1.5" fill="#7d582e" />
                      <circle cx="44" cy="33" r="1.5" fill="#7d582e" />
                    </svg>
                    <svg *ngSwitchDefault viewBox="0 0 64 64" aria-hidden="true">
                      <rect width="64" height="64" fill="#eaf4e6" />
                      <path d="M18 48 C18 24 44 16 48 18 C48 42 36 48 18 48 Z" fill="#439649" />
                      <path d="M18 48 L44 22" stroke="#2d6d31" stroke-width="2.5" stroke-linecap="round" />
                    </svg>
                  </ng-container>
                </span>

                <div class="ident">
                  <h3 class="name">
                    <span>{{ c.name }}</span>
                    <span class="tohfa-badge tohfa-badge-sm" [ngClass]="statusMeta[c.status].badge">{{ S.STATUS_LABEL[c.status] }}</span>
                  </h3>
                  <ng-container *ngIf="v.open && !v.harvested; else collapsedMeta">
                    <p class="line">{{ S.cropIdLine(c.displayId) }}<span class="sep" aria-hidden="true">|</span>{{ c.plot }}</p>
                    <p class="line">{{ S.acres(c.areaAcres) }}</p>
                  </ng-container>
                  <ng-template #collapsedMeta>
                    <p class="line">{{ c.zone }}<span class="sep" aria-hidden="true">|</span>{{ c.plot }}</p>
                    <p class="line">{{ S.planted(day(c.plantedOn)) }}</p>
                  </ng-template>
                </div>

                <div class="stage">
                  <ng-container *ngIf="v.harvested; else growth">
                    <p class="col-label">{{ S.HARVESTED_ON }}</p>
                    <p class="col-value">{{ c.harvestedOn ? day(c.harvestedOn) : S.NO_DATE }}</p>
                    <p class="line" *ngIf="c.yieldKg !== null">{{ S.yieldKg(c.yieldKg) }}</p>
                  </ng-container>
                  <ng-template #growth>
                    <p class="col-label">{{ S.GROWTH_STAGE }}</p>
                    <p class="col-value">{{ v.open ? stageName(c) : stageSummary(c) }}</p>
                    <div class="bar" role="img" [attr.aria-label]="S.segmentsLabel(reached(c), stages.length)">
                      <span class="seg" *ngFor="let s of segments(c)" [ngClass]="s"></span>
                    </div>
                  </ng-template>
                </div>

                <div class="right">
                  <ng-container *ngIf="v.harvested; else expected">
                    <p class="line">{{ S.gradeLine(gradeShort(c)) }}</p>
                    <p class="harvested-status">
                      <span class="material-symbols-outlined icon" aria-hidden="true">check_circle</span>{{ S.STATUS_HARVESTED }}
                    </p>
                  </ng-container>
                  <ng-template #expected>
                    <ng-container *ngIf="v.open; else expectedCollapsed">
                      <p class="line">{{ S.planted(day(c.plantedOn)) }}</p>
                      <p class="line">{{ c.expectedHarvestOn ? day(c.expectedHarvestOn) : S.NO_DATE }}</p>
                    </ng-container>
                    <ng-template #expectedCollapsed>
                      <p class="col-label">{{ S.EXPECTED_HARVEST }}</p>
                      <p class="col-value">{{ c.expectedHarvestOn ? day(c.expectedHarvestOn) : S.NO_DATE }}</p>
                      <p class="muted-cap" *ngIf="c.expectedHarvestOn">{{ S.CALCULATED }}</p>
                    </ng-template>
                  </ng-template>
                </div>

                <button
                  type="button"
                  class="chevron"
                  [attr.aria-expanded]="v.open"
                  [attr.aria-controls]="ids.detail + c.id"
                  [attr.aria-label]="S.expandLabel(c.name, v.open)"
                  (click)="toggle(c.id)"
                >
                  <span class="material-symbols-outlined icon" aria-hidden="true">{{ v.open ? 'expand_less' : 'expand_more' }}</span>
                </button>
              </div>

              <div class="detail" *ngIf="v.open" [id]="ids.detail + c.id">
                <dl class="facts" [attr.aria-label]="S.CROP_DETAILS_LABEL">
                  <div>
                    <dt>{{ S.SEED_SOURCE }}</dt>
                    <dd>{{ c.seedSource }}</dd>
                    <dt>{{ S.GRADE }}</dt>
                    <dd>{{ gradeShort(c) }}</dd>
                  </div>
                  <div>
                    <dt>{{ S.HARVEST }}</dt>
                    <dd>{{ c.harvestedOn && c.yieldKg !== null ? S.harvestedSummary(c.yieldKg, day(c.harvestedOn)) : S.NOT_HARVESTED }}</dd>
                    <dt>{{ S.SOURCE }}</dt>
                    <dd>{{ c.addedBy }}</dd>
                  </div>
                </dl>

                <div class="actions" *ngIf="!v.harvested; else closedNote">
                  <button
                    type="button"
                    class="tohfa-btn tohfa-btn-outline-amber"
                    [id]="ids.edit + c.id"
                    [attr.aria-label]="S.editLabel(c.name)"
                    (click)="openEdit(c.id)"
                  >
                    <span class="material-symbols-outlined icon" aria-hidden="true">edit</span>{{ S.BTN_EDIT }}
                  </button>
                  <button
                    type="button"
                    class="tohfa-btn tohfa-btn-outline-amber"
                    [attr.aria-label]="S.updateStageLabel(c.name)"
                    (click)="dialog.set({ kind: 'stage', cropId: c.id })"
                  >
                    <span class="material-symbols-outlined icon" aria-hidden="true">sync</span>{{ S.BTN_UPDATE_STAGE }}
                  </button>
                  <button
                    type="button"
                    class="tohfa-btn btn-harvest"
                    [attr.aria-label]="S.recordHarvestLabel(c.name)"
                    (click)="dialog.set({ kind: 'harvest', cropId: c.id })"
                  >
                    <span class="material-symbols-outlined icon" aria-hidden="true">agriculture</span>{{ S.BTN_RECORD_HARVEST }}
                  </button>
                </div>
                <ng-template #closedNote>
                  <p class="closed">{{ S.HARVESTED_CLOSED }}</p>
                </ng-template>
              </div>
            </ng-container>
          </li>
        </ul>

        <ng-template #noCrops>
          <p class="tohfa-card empty">{{ loading() ? S.LOADING : loadError() ? S.LOAD_ERROR : crops().length === 0 ? S.NO_CROPS : S.NO_MATCHES }}</p>
        </ng-template>
      </div>
    </ng-template>

    <tohfa-farmer-crops-harvest-dialog
      *ngIf="dialogCrop('harvest') as hc"
      [crop]="hc"
      [farmerName]="farmerName"
      [farmerCode]="farmerCode"
      (dismissed)="dialog.set(null)"
      (confirmed)="recordHarvest(hc.id, $event)"
    ></tohfa-farmer-crops-harvest-dialog>

    <tohfa-farmer-crops-stage-dialog
      *ngIf="dialogCrop('stage') as sc"
      [crop]="sc"
      (dismissed)="dialog.set(null)"
      (confirmed)="updateStage(sc.id, $event)"
    ></tohfa-farmer-crops-stage-dialog>

    <div class="tohfa-dialog-scrim" *ngIf="isPlantDialog()" (click)="dialog.set(null)">
      <div class="tohfa-dialog pc-dialog" role="dialog" aria-modal="true" aria-labelledby="plant-crop-title" tohfaDialogFocus (dialogClose)="dialog.set(null)" (click)="$event.stopPropagation()">
        <header class="pc-head">
          <span class="material-symbols-outlined pc-head-icon" aria-hidden="true">eco</span>
          <h2 class="pc-title" id="plant-crop-title">{{ S.BTN_PLANT_CROP }}</h2>
          <button type="button" class="pc-close" [attr.aria-label]="S.BTN_CLOSE" (click)="dialog.set(null)">
            <span class="material-symbols-outlined icon" aria-hidden="true">close</span>
          </button>
        </header>
        <div class="pc-body">
          <label class="pc-field full">
            <span class="pc-label">{{ S.CROP_NAME }} <span class="pc-req">*</span></span>
            <input type="text" class="tohfa-input" placeholder="e.g. Beetroot" [(ngModel)]="plantDraft.name" />
          </label>
          <label class="pc-field">
            <span class="pc-label">Plot <span class="pc-req">*</span></span>
            <select class="tohfa-input" [(ngModel)]="plantDraft.plot">
              <option value="Plot 1">Plot 1</option>
              <option value="Plot 2">Plot 2</option>
              <option value="Plot A">Plot A</option>
              <option value="Plot 3">Plot 3</option>
            </select>
          </label>
          <label class="pc-field">
            <span class="pc-label">Area (acres)</span>
            <input type="number" step="0.1" min="0.1" class="tohfa-input" [(ngModel)]="plantDraft.areaAcres" />
          </label>
          <label class="pc-field">
            <span class="pc-label">{{ S.PLANTED_ON }} <span class="pc-req">*</span></span>
            <input type="date" class="tohfa-input" [(ngModel)]="plantDraft.plantedOn" />
          </label>
          <label class="pc-field">
            <span class="pc-label">{{ S.EXPECTED_HARVEST }}</span>
            <input type="date" class="tohfa-input" [(ngModel)]="plantDraft.expectedHarvestOn" />
          </label>
          <label class="pc-field">
            <span class="pc-label">Seed Source</span>
            <select class="tohfa-input" [(ngModel)]="plantDraft.seedSource">
              <option value="Own saved seed">Own saved seed</option>
              <option value="Purchased seed">Purchased seed</option>
            </select>
          </label>
          <label class="pc-field">
            <span class="pc-label">Target Grade</span>
            <select class="tohfa-input" [(ngModel)]="plantDraft.grade">
              <option *ngFor="let g of gradeOptions" [ngValue]="g.value">{{ g.label }}</option>
            </select>
          </label>
        </div>
        <footer class="pc-foot">
          <button type="button" class="tohfa-btn tohfa-btn-cancel" (click)="dialog.set(null)">{{ S.BTN_CANCEL }}</button>
          <button type="button" class="tohfa-btn tohfa-btn-primary" [disabled]="!plantDraft.name.trim() || !plantDraft.plantedOn" (click)="submitPlant()">
            {{ S.BTN_PLANT_CROP }}
          </button>
        </footer>
      </div>
    </div>
  `,
})
export class FarmerCropsTabComponent {
  private readonly locale = inject(LOCALE_ID);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly records = inject(FarmRecordsService);
  private readonly destroyRef = inject(DestroyRef);

  /** Shown in the Record Harvest dialog's "Editing for …" banner. */
  @Input() farmerName = '';
  /** Farmer code (e.g. FMR-00124), shown next to the name in the same banner. */
  @Input() farmerCode = '';
  /** The farmer's UUID: the plantings are `GET /admin/produce/records?farmerId=`. Nothing is fetched without it. */
  @Input() set farmerId(value: string | null | undefined) {
    if (value) this.load(value);
  }
  @Output() readonly fullPageEditChange = new EventEmitter<boolean>();

  readonly loading = signal(false);
  readonly loadError = signal(false);

  private load(farmerId: string): void {
    this.loading.set(true);
    this.loadError.set(false);
    this.records
      .listCrops(farmerId)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (list) => {
          this.crops.set(list);
          this.expandedId.set(null);
          this.loading.set(false);
        },
        error: () => {
          this.loadError.set(true);
          this.loading.set(false);
        },
      });
  }

  readonly S = S;
  readonly stages = CROP_STAGES;
  readonly statusMeta = CROP_STATUS_META;
  readonly gradeOptions = CROP_GRADE_OPTIONS;

  readonly ids = (() => {
    const p = `farmer-crops-${nextCropsId++}`;
    return { detail: `${p}-detail-`, edit: `${p}-edit-` };
  })();

  readonly crops = signal<readonly FarmerCropRecordMock[]>([]);
  readonly query = signal('');
  readonly filterOpen = signal(false);
  readonly statusFilter = signal<FarmCropStatusMock | 'ALL'>('ALL');
  /** One card open at a time, as in the design (which opens Carrot - Nantes). */
  readonly expandedId = signal<string | null>(null);
  readonly editingId = signal<string | null>(null);
  readonly dialog = signal<DialogState>(null);

  plantDraft = {
    name: '',
    plot: 'Plot 1',
    areaAcres: 1.0,
    plantedOn: CROPS_MOCK_TODAY,
    expectedHarvestOn: addDays(CROPS_MOCK_TODAY, 90),
    seedSource: 'Own saved seed',
    grade: 'GRADE_A' as CropGradeMock,
  };

  readonly isPlantDialog = computed(() => this.dialog()?.kind === 'plant');
  readonly editingCrop = computed(() => this.crops().find((c) => c.id === this.editingId()) ?? null);

  /** Client-side convenience filter over name, zone, plot, crop ID, status and stage. */
  readonly visibleCrops = computed(() => {
    const q = this.query().trim().toLowerCase();
    const st = this.statusFilter();
    return this.crops().filter((c) => {
      if (st !== 'ALL' && c.status !== st) return false;
      if (!q) return true;
      return [c.name, c.zone, c.plot, c.displayId, S.STATUS_LABEL[c.status], this.stageName(c)].some((f) => f.toLowerCase().includes(q));
    });
  });

  cropVisualKind(name: string): 'tomato' | 'carrot' | 'potato' | 'leaf' {
    const low = name.toLowerCase();
    if (low.includes('tomato')) return 'tomato';
    if (low.includes('carrot')) return 'carrot';
    if (low.includes('potato')) return 'potato';
    return 'leaf';
  }

  openPlantDialog(): void {
    this.plantDraft = {
      name: '',
      plot: 'Plot 1',
      areaAcres: 1.0,
      plantedOn: CROPS_MOCK_TODAY,
      expectedHarvestOn: addDays(CROPS_MOCK_TODAY, 90),
      seedSource: 'Own saved seed',
      grade: 'GRADE_A',
    };
    this.dialog.set({ kind: 'plant' });
  }

  submitPlant(): void {
    const name = this.plantDraft.name.trim();
    if (!name || !this.plantDraft.plantedOn) return;
    const base = this.crops()[0];
    const idx = this.crops().length + 1;
    const newCrop: FarmerCropRecordMock = {
      id: `crop-new-${Date.now()}`,
      displayId: `CRP-${String(idx).padStart(4, '0')}`,
      name,
      zone: 'Coonoor',
      plot: this.plantDraft.plot,
      areaAcres: Number(this.plantDraft.areaAcres) || 1.0,
      status: 'PLANNED',
      plantedOn: this.plantDraft.plantedOn,
      expectedHarvestOn: this.plantDraft.expectedHarvestOn || null,
      stageIndex: 0,
      stageDates: [this.plantDraft.plantedOn, null, null, null, null, null, null],
      seedSource: this.plantDraft.seedSource,
      grade: this.plantDraft.grade,
      harvestedOn: null,
      yieldKg: null,
      harvestSource: null,
      harvestNotes: '',
      addedBy: 'Added by Demo Super Admin',
      master: { ...(base?.master ?? blankCropMaster()), code: `CRP-${String(idx).padStart(3, '0')}`, localName: name },
    };
    this.crops.update((list) => [newCrop, ...list]);
    this.expandedId.set(newCrop.id);
    this.dialog.set(null);
  }

  trackCrop(_: number, c: FarmerCropRecordMock): string {
    return c.id;
  }

  valueOf(event: Event): string {
    return (event.target as HTMLInputElement).value;
  }

  day(iso: string): string {
    return formatCropDay(iso, this.locale);
  }

  stageName(c: FarmerCropRecordMock): string {
    const def = c.stageIndex === null ? undefined : CROP_STAGES[c.stageIndex];
    return def ? S.STAGE_LABEL[def.code] : S.NO_STAGE;
  }

  /** "5 of 7 – Flowering" */
  stageSummary(c: FarmerCropRecordMock): string {
    return c.stageIndex === null ? S.NO_STAGE : S.stageOf(c.stageIndex + 1, CROP_STAGES.length, this.stageName(c));
  }

  segments(c: FarmerCropRecordMock): StageSegmentState[] {
    return stageSegments(c);
  }

  reached(c: FarmerCropRecordMock): number {
    return c.stageIndex === null ? 0 : c.stageIndex + 1;
  }

  gradeShort(c: FarmerCropRecordMock): string {
    return CROP_GRADE_OPTIONS.find((g) => g.value === c.grade)?.short ?? S.NO_DATE;
  }

  toggle(id: string): void {
    this.expandedId.update((cur) => (cur === id ? null : id));
  }

  dialogCrop(kind: 'harvest' | 'stage'): FarmerCropRecordMock | null {
    const d = this.dialog();
    if (!d || d.kind !== kind) return null;
    return this.crops().find((c) => c.id === d.cropId) ?? null;
  }

  openEdit(id: string): void {
    this.editingId.set(id);
    this.fullPageEditChange.emit(true);
    setTimeout(() => this.host.nativeElement.querySelector<HTMLElement>('tohfa-farmer-crops-edit [data-autofocus]')?.focus());
  }

  closeEdit(): void {
    const id = this.editingId();
    this.editingId.set(null);
    this.fullPageEditChange.emit(false);
    // Return focus to the Edit button the page was opened from.
    if (id) setTimeout(() => this.host.nativeElement.querySelector<HTMLElement>(`#${this.ids.edit}${id}`)?.focus());
  }

  saveEdit(result: EditCropResult): void {
    const id = this.editingId();
    if (id) this.patch(id, (c) => ({ ...c, name: result.name, master: result.master }));
    this.closeEdit();
  }

  recordHarvest(id: string, r: HarvestResult): void {
    const last = CROP_STAGES.length - 1;
    this.patch(id, (c) => {
      const stageDates = [...c.stageDates];
      stageDates[last] = stageDates[last] ?? r.harvestedOn;
      return {
        ...c,
        status: 'HARVESTED',
        stageIndex: last,
        stageDates,
        harvestedOn: r.harvestedOn,
        yieldKg: r.yieldKg,
        grade: r.grade ?? c.grade,
        harvestSource: r.source,
        harvestNotes: r.notes,
      };
    });
    this.dialog.set(null);
  }

  /**
   * Advances the stage. The expected-harvest estimate is re-derived from the placeholder data only:
   * the new stage's completion date plus the crop's typical days for the stages before Harvest.
   */
  updateStage(id: string, r: StageUpdateResult): void {
    const last = CROP_STAGES.length - 1;
    this.patch(id, (c) => {
      const stageDates = [...c.stageDates];
      stageDates[r.stageIndex] = r.stageDate;
      const remaining = c.master.stageDays.slice(r.stageIndex + 1, last).reduce((sum, d) => sum + d, 0);
      const expectedHarvestOn = r.stageIndex === last ? r.stageDate : addDays(r.completionDate, remaining);
      return { ...c, stageIndex: r.stageIndex, stageDates, expectedHarvestOn };
    });
    this.dialog.set(null);
  }

  private patch(id: string, fn: (c: FarmerCropRecordMock) => FarmerCropRecordMock): void {
    this.crops.update((list) => list.map((c) => (c.id === id ? fn(c) : c)));
  }
}
