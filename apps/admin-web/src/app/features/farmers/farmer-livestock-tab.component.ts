/**
 * Farmers Management → Farmer Details → Farmer Records → Livestock sub-tab (SA-M3-S12…S12h).
 *
 * Renders the content below the parent's sub-tab pills: the livestock list (search, cards), the
 * five-step Edit Livestock Record stepper, the saved modal, the Log Production modal and the End
 * record modal.
 *
 * UI ONLY. The dataset is `farmer-livestock.mock.ts`; edits, logged production and ended records
 * live in local state and are lost on reload. "Register animal" and the filter button are
 * deliberately inert — there are no designs for them yet. The only admin livestock API today is the
 * read-only GET /admin/farmers/{farmerId}/livestock/animals (`admin.livestock.view_all`); when
 * this tab is integrated, the write routes go into docs/openapi.yaml first, each with its own
 * `requirePermission` code in docs/rbac.json and an audit_log row.
 */
import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, EventEmitter, Input, LOCALE_ID, Output, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { blankDraft } from '../farm-records/farm-records.logic';
import { FarmRecordsService } from '../farm-records/farm-records.service';
import { DialogFocusDirective } from './dialog-focus.directive';
import { FarmerLivestockEditComponent } from './farmer-livestock-edit.component';
import { FarmerLivestockEndDialogComponent } from './farmer-livestock-end-dialog.component';
import { FarmerLivestockLogDialogComponent, type LivestockLogEvent } from './farmer-livestock-log-dialog.component';
import { FarmerLivestockSavedDialogComponent } from './farmer-livestock-saved-dialog.component';
import {
  BREED_OPTIONS_BY_TYPE,
  GENDER_OPTIONS,
  LIVESTOCK_TYPE_OPTIONS,
  ORGANIC_STATUS_OPTIONS,
  PRODUCTION_TYPE_OPTIONS,
  SOURCE_FARM_OPTIONS,
  type LivestockAnimal,
  type LivestockEndEvent,
  type LivestockRecordDraft,
} from './farmer-livestock.mock';
import {
  LIVESTOCK_SHARED_STYLES,
  animalTitle,
  formatLivestockDate,
  livestockTypeLabel,
  optionLabel,
  productionUnit,
} from './farmer-livestock-shared';
import { FARMER_LIVESTOCK_STRINGS as S } from './farmer-livestock-tab.strings';

type View = 'list' | 'edit';

/** Number of stepper sections a save covers (Basic, Feed, Production, Breeding, Health). */
const SECTION_COUNT = S.STEPS.length;

let nextLivestockId = 0;

@Component({
  selector: 'tohfa-farmer-livestock-tab',
  standalone: true,
  imports: [
    CommonModule,
    FormsModule,
    DialogFocusDirective,
    FarmerLivestockEditComponent,
    FarmerLivestockEndDialogComponent,
    FarmerLivestockLogDialogComponent,
    FarmerLivestockSavedDialogComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [
    LIVESTOCK_SHARED_STYLES,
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

      /* ---------- Head ---------- */
      .head {
        display: flex;
        align-items: flex-start;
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
      .btn-add {
        min-height: var(--tohfa-min-touch-target);
        padding: var(--space-10) var(--space-24);
        font-size: var(--fs-cell);
      }

      /* ---------- Search ---------- */
      .search {
        position: relative;
        display: flex;
        align-items: center;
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
        padding-right: calc(var(--space-16) + var(--space-28));
        border-radius: var(--r-md);
      }
      .filter-btn {
        position: absolute;
        right: var(--space-8);
        display: inline-flex;
        align-items: center;
        justify-content: center;
        padding: var(--space-6);
        border: none;
        border-radius: var(--r-xs);
        background: none;
        color: var(--tohfa-slate);
        cursor: pointer;
      }
      .filter-btn .icon {
        font-size: var(--icon-nav);
      }
      .filter-btn:hover,
      .filter-btn.active {
        color: var(--tohfa-amber);
        background: var(--tohfa-amber-tint);
      }
      .filter-btn:focus-visible {
        outline: none;
        box-shadow: var(--tohfa-focus-ring);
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
      .thumb {
        overflow: hidden;
      }
      .thumb svg {
        width: 100%;
        height: 100%;
        display: block;
      }
      /* ---------- Register animal modal ---------- */
      .reg-dialog {
        display: flex;
        flex-direction: column;
        width: min(580px, calc(100vw - 32px));
        max-height: calc(100vh - 48px);
        padding: 0;
        overflow: hidden;
      }
      .reg-head {
        display: flex;
        align-items: center;
        gap: var(--space-12);
        padding: var(--space-20) var(--space-24) var(--space-16);
        border-bottom: var(--border-divider);
      }
      .reg-head-icon {
        font-size: var(--icon-dialog-close);
        color: var(--tohfa-amber);
      }
      .reg-title {
        flex: 1;
        margin: 0;
        font-size: var(--fs-title-dialog);
        font-weight: var(--fw-xbold);
      }
      .reg-close {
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
      .reg-body {
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: var(--space-14);
        padding: var(--space-20) var(--space-24);
        overflow-y: auto;
      }
      .reg-field {
        display: flex;
        flex-direction: column;
        gap: var(--space-6);
      }
      .reg-field.full {
        grid-column: 1 / -1;
      }
      .reg-label {
        font-size: var(--fs-dense);
        font-weight: var(--fw-bold);
      }
      .reg-req {
        color: var(--err);
      }
      .reg-foot {
        display: flex;
        justify-content: flex-end;
        gap: var(--space-12);
        padding: var(--space-14) var(--space-24) var(--space-20);
        border-top: var(--border-divider);
      }
      .count {
        margin: 0;
        font-size: var(--fs-dense);
        color: var(--tohfa-slate);
      }

      /* ---------- Cards ---------- */
      .animals {
        display: flex;
        flex-direction: column;
        gap: var(--space-14);
        margin: 0;
        padding: 0;
        list-style: none;
      }
      .animal {
        display: grid;
        grid-template-columns: auto minmax(0, 1.5fr) minmax(0, 0.9fr) minmax(0, 1.3fr) auto;
        align-items: center;
        gap: var(--space-16);
        padding: var(--space-18);
      }
      .animal.ended {
        background: var(--tohfa-page);
      }
      .ident {
        display: flex;
        flex-direction: column;
        gap: var(--space-6);
        min-width: 0;
      }
      .animal-title {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: var(--space-10);
        margin: 0;
        font-size: var(--fs-card);
        font-weight: var(--fw-xbold);
      }
      .animal-title:focus {
        outline: none;
      }
      .meta {
        display: flex;
        flex-direction: column;
        gap: var(--space-4);
        margin: 0;
        padding: 0;
        list-style: none;
        font-size: var(--fs-dense);
        color: var(--tohfa-slate);
      }
      .meta li {
        display: inline-flex;
        align-items: center;
        gap: var(--space-6);
      }
      .meta .icon {
        font-size: var(--icon-row-action);
      }
      .facts {
        display: flex;
        flex-direction: column;
        gap: var(--space-6);
        margin: 0;
        font-size: var(--fs-dense);
      }
      .facts dt {
        font-weight: var(--fw-bold);
        color: var(--tohfa-slate);
      }
      .facts dd {
        margin: 0;
        font-weight: var(--fw-xbold);
      }
      .actions {
        display: flex;
        flex-wrap: wrap;
        justify-content: flex-end;
        gap: var(--space-8);
      }
      .actions .tohfa-btn {
        min-height: var(--tohfa-min-touch-target);
        padding: var(--space-8) var(--space-14);
        border-radius: var(--tohfa-radius-button);
        font-size: var(--fs-dense);
      }
      .actions .icon {
        font-size: var(--icon-row-action);
      }
      .btn-end {
        border: 1px solid var(--err);
        background: var(--tohfa-surface);
        color: var(--err);
      }
      .btn-end:hover {
        background: var(--err-bg);
      }

      .empty {
        margin: 0;
        padding: var(--space-24);
        font-size: var(--fs-cell);
        color: var(--tohfa-slate);
        text-align: center;
      }

      @media (max-width: 1100px) {
        .animal {
          grid-template-columns: auto minmax(0, 1fr) minmax(0, 1fr);
        }
        .ident {
          grid-column: 2 / -1;
        }
        .facts:first-of-type {
          grid-column: 2;
        }
        .actions {
          grid-column: 1 / -1;
        }
      }
      @media (max-width: 720px) {
        .head {
          flex-wrap: wrap;
        }
        .animal {
          grid-template-columns: auto minmax(0, 1fr);
        }
        .ident,
        .facts,
        .facts:first-of-type {
          grid-column: 2;
        }
      }
    `,
  ],
  template: `
    <ng-container *ngIf="view() === 'list'; else editView">
      <div class="page">
        <div class="head">
          <div class="head-text">
            <span class="material-symbols-outlined head-icon" aria-hidden="true">pets</span>
            <h2 class="title" [id]="ids.heading" tabindex="-1">{{ S.TITLE }}</h2>
            <p class="subtitle">{{ S.SUBTITLE }}</p>
          </div>
          <button type="button" class="tohfa-btn tohfa-btn-primary btn-add" (click)="openRegisterDialog()">
            <span class="material-symbols-outlined icon" aria-hidden="true">add</span>{{ S.BTN_REGISTER }}
          </button>
        </div>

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
          <button
            type="button"
            class="filter-btn"
            [class.active]="filterOpen() || statusFilter() !== 'ALL' || typeFilter() !== 'ALL'"
            [attr.aria-expanded]="filterOpen()"
            [attr.aria-label]="S.FILTERS_LABEL"
            [title]="S.FILTERS_LABEL"
            (click)="filterOpen.set(!filterOpen())"
          >
            <span class="material-symbols-outlined icon" aria-hidden="true">tune</span>
          </button>
        </div>

        <div class="filter-bar" *ngIf="filterOpen()">
          <div class="filter-chips">
            <span class="filter-label">Status:</span>
            <button type="button" class="filter-chip" [class.active]="statusFilter() === 'ALL'" (click)="statusFilter.set('ALL')">All</button>
            <button type="button" class="filter-chip" [class.active]="statusFilter() === 'ACTIVE'" (click)="statusFilter.set('ACTIVE')">Active</button>
            <button type="button" class="filter-chip" [class.active]="statusFilter() === 'ENDED'" (click)="statusFilter.set('ENDED')">Ended</button>
          </div>
          <div class="filter-chips">
            <span class="filter-label">Type:</span>
            <button type="button" class="filter-chip" [class.active]="typeFilter() === 'ALL'" (click)="typeFilter.set('ALL')">All Types</button>
            <button *ngFor="let t of typeOptions" type="button" class="filter-chip" [class.active]="typeFilter() === t.value" (click)="typeFilter.set(t.value)">
              {{ t.label }}
            </button>
            <button *ngIf="statusFilter() !== 'ALL' || typeFilter() !== 'ALL' || query().trim() !== ''" type="button" class="filter-clear" (click)="statusFilter.set('ALL'); typeFilter.set('ALL'); query.set('')">
              Clear
            </button>
          </div>
        </div>

        <p class="count" aria-live="polite">{{ S.count(visibleAnimals().length) }}</p>

        <ul class="animals" *ngIf="visibleAnimals().length > 0; else noAnimals">
          <li class="tohfa-card animal" *ngFor="let a of visibleAnimals(); trackBy: trackAnimal" [class.ended]="a.status === 'ENDED'">
            <span class="thumb" role="img" [attr.aria-label]="a.record.hasPhoto ? S.PHOTO_ALT : S.NO_PHOTO">
              <ng-container *ngIf="a.record.hasPhoto; else noLvPhoto" [ngSwitch]="a.record.livestockType">
                <svg *ngSwitchCase="'CATTLE'" viewBox="0 0 64 64" aria-hidden="true">
                  <rect width="64" height="64" fill="#e5f0d8" />
                  <path d="M0 44 L64 44 L64 64 L0 64 Z" fill="#6aa84f" />
                  <ellipse cx="32" cy="37" rx="16" ry="11" fill="#ffffff" stroke="#2f3237" stroke-width="1.5" />
                  <circle cx="24" cy="36" r="4.5" fill="#2f3237" />
                  <circle cx="38" cy="39" r="3.5" fill="#2f3237" />
                  <circle cx="44" cy="27" r="7.5" fill="#ffffff" stroke="#2f3237" stroke-width="1.5" />
                  <circle cx="46" cy="25" r="2" fill="#2f3237" />
                </svg>
                <svg *ngSwitchCase="'POULTRY'" viewBox="0 0 64 64" aria-hidden="true">
                  <rect width="64" height="64" fill="#e6f2da" />
                  <path d="M0 46 L64 46 L64 64 L0 64 Z" fill="#5da646" />
                  <ellipse cx="32" cy="38" rx="13" ry="9.5" fill="#9c5121" />
                  <circle cx="42" cy="26" r="6" fill="#b35c24" />
                  <path d="M40 19 L43 16 L45 20 Z" fill="#d93829" />
                  <path d="M48 26 L53 28 L48 29 Z" fill="#e69138" />
                </svg>
                <svg *ngSwitchCase="'GOAT'" viewBox="0 0 64 64" aria-hidden="true">
                  <rect width="64" height="64" fill="#ebf3e2" />
                  <path d="M0 45 L64 45 L64 64 L0 64 Z" fill="#77b357" />
                  <ellipse cx="30" cy="38" rx="14" ry="9" fill="#3a3d40" />
                  <circle cx="43" cy="27" r="6.5" fill="#2b2d30" />
                  <path d="M40 21 Q38 15 43 15" stroke="#8c7a6b" stroke-width="2" fill="none" />
                </svg>
                <svg *ngSwitchDefault viewBox="0 0 64 64" aria-hidden="true">
                  <rect width="64" height="64" fill="#edf2e6" />
                  <circle cx="32" cy="34" r="14" fill="#8d6e63" />
                </svg>
              </ng-container>
              <ng-template #noLvPhoto>
                <span class="material-symbols-outlined icon" aria-hidden="true">hide_image</span>
              </ng-template>
            </span>

            <div class="ident">
              <h3 class="animal-title" [id]="ids.card + a.id" tabindex="-1">
                <span>{{ title(a) }}</span>
                <span
                  class="tohfa-badge tohfa-badge-sm status-pill"
                  [ngClass]="a.status === 'ACTIVE' ? 'tohfa-badge-success' : 'tohfa-badge-neutral'"
                  >{{ a.status === 'ACTIVE' ? S.STATUS_ACTIVE : S.STATUS_ENDED }}</span
                >
              </h3>
              <ul class="meta">
                <li><span class="material-symbols-outlined icon" aria-hidden="true">tag</span>{{ S.animalIdLine(a.animalId) }}</li>
                <li>
                  <span class="material-symbols-outlined icon" aria-hidden="true">calendar_today</span>
                  <time [attr.datetime]="a.record.acquiredOn">{{ S.acquiredLine(date(a.record.acquiredOn)) }}</time>
                </li>
              </ul>
            </div>

            <dl class="facts">
              <dt>{{ S.COL_BREED }}</dt>
              <dd>{{ a.record.breed || S.DASH }}</dd>
              <dt>{{ S.COL_PRODUCTION_LOGS }}</dt>
              <dd>{{ a.productionLogCount }}</dd>
            </dl>

            <dl class="facts">
              <dt>{{ S.COL_LATEST }}</dt>
              <dd>{{ latest(a) }}</dd>
              <dt>{{ S.COL_SOURCE }}</dt>
              <dd>{{ a.addedByFarmer ? S.SOURCE_FARMER : S.SOURCE_ADMIN }}</dd>
            </dl>

            <div class="actions" *ngIf="a.status === 'ACTIVE'">
              <button
                type="button"
                class="tohfa-btn tohfa-btn-outline-amber"
                [attr.aria-label]="S.actionLabel(S.BTN_LOG_PRODUCTION, title(a))"
                (click)="logTarget.set(a)"
              >
                <span class="material-symbols-outlined icon" aria-hidden="true">bar_chart</span>{{ S.BTN_LOG_PRODUCTION }}
              </button>
              <button
                type="button"
                class="tohfa-btn tohfa-btn-outline-amber"
                [attr.aria-label]="S.actionLabel(S.BTN_EDIT, title(a))"
                (click)="openEdit(a)"
              >
                <span class="material-symbols-outlined icon" aria-hidden="true">edit</span>{{ S.BTN_EDIT }}
              </button>
              <button
                type="button"
                class="tohfa-btn btn-end"
                [attr.aria-label]="S.actionLabel(S.BTN_END_RECORD, title(a))"
                (click)="endTarget.set(a)"
              >
                <span class="material-symbols-outlined icon" aria-hidden="true">delete</span>{{ S.BTN_END_RECORD }}
              </button>
            </div>
          </li>
        </ul>

        <ng-template #noAnimals>
          <p class="tohfa-card empty">{{ loading() ? S.LOADING : loadError() ? S.LOAD_ERROR : animals().length === 0 ? S.NO_ANIMALS : S.NO_MATCHES }}</p>
        </ng-template>
      </div>
    </ng-container>

    <ng-template #editView>
      <tohfa-farmer-livestock-edit
        *ngIf="editing() as a"
        [animal]="a"
        [farmerName]="farmerName"
        [farmerCode]="farmerCode"
        (cancelled)="closeEdit(a.id)"
        (saved)="onSaved(a.id, $event)"
      ></tohfa-farmer-livestock-edit>
    </ng-template>

    <div class="tohfa-dialog-scrim" *ngIf="registerOpen()" (click)="registerOpen.set(false)">
      <div class="tohfa-dialog reg-dialog" role="dialog" aria-modal="true" aria-labelledby="reg-lv-title" tohfaDialogFocus (dialogClose)="registerOpen.set(false)" (click)="$event.stopPropagation()">
        <header class="reg-head">
          <span class="material-symbols-outlined reg-head-icon" aria-hidden="true">pets</span>
          <h2 class="reg-title" id="reg-lv-title">{{ S.BTN_REGISTER }}</h2>
          <button type="button" class="reg-close" [attr.aria-label]="S.BTN_CANCEL" (click)="registerOpen.set(false)">
            <span class="material-symbols-outlined icon" aria-hidden="true">close</span>
          </button>
        </header>
        <div class="reg-body">
          <label class="reg-field">
            <span class="reg-label">{{ S.LIVESTOCK_TYPE }} <span class="reg-req">*</span></span>
            <select class="tohfa-input" [(ngModel)]="registerDraft.livestockType" (ngModelChange)="onRegisterTypeChange($event)">
              <option *ngFor="let t of typeOptions" [value]="t.value">{{ t.label }}</option>
            </select>
          </label>
          <label class="reg-field">
            <span class="reg-label">{{ S.SPECIES }} <span class="reg-req">*</span></span>
            <select class="tohfa-input" [(ngModel)]="registerDraft.breed">
              <option *ngFor="let b of registerBreeds()" [value]="b.value">{{ b.label }}</option>
            </select>
          </label>
          <label class="reg-field">
            <span class="reg-label">{{ S.GENDER }} <span class="reg-req">*</span></span>
            <select class="tohfa-input" [(ngModel)]="registerDraft.gender">
              <option *ngFor="let g of genderOptions" [value]="g.value">{{ g.label }}</option>
            </select>
          </label>
          <label class="reg-field">
            <span class="reg-label">{{ S.TAG }} <span class="reg-req">*</span></span>
            <input type="text" class="tohfa-input" placeholder="e.g. COW-05-KAVERI" [(ngModel)]="registerDraft.tag" />
          </label>
          <label class="reg-field">
            <span class="reg-label">{{ S.NAME }}</span>
            <input type="text" class="tohfa-input" placeholder="e.g. Kaveri" [(ngModel)]="registerDraft.name" />
          </label>
          <label class="reg-field">
            <span class="reg-label">{{ S.ACQUIRED_ON }} <span class="reg-req">*</span></span>
            <input type="date" class="tohfa-input" [(ngModel)]="registerDraft.acquiredOn" />
          </label>
          <label class="reg-field">
            <span class="reg-label">{{ S.SOURCE_FARM }}</span>
            <select class="tohfa-input" [(ngModel)]="registerDraft.sourceFarm">
              <option *ngFor="let s of sourceFarmOptions" [value]="s.value">{{ s.label }}</option>
            </select>
          </label>
          <label class="reg-field">
            <span class="reg-label">{{ S.ORGANIC_STATUS }}</span>
            <select class="tohfa-input" [(ngModel)]="registerDraft.organicStatus">
              <option *ngFor="let o of organicOptions" [value]="o.value">{{ o.label }}</option>
            </select>
          </label>
          <label class="reg-field full">
            <span class="reg-label">{{ S.NOTES }}</span>
            <textarea class="tohfa-input" rows="2" placeholder="Optional details about this animal..." [(ngModel)]="registerDraft.notes"></textarea>
          </label>
        </div>
        <footer class="reg-foot">
          <button type="button" class="tohfa-btn tohfa-btn-cancel" (click)="registerOpen.set(false)">{{ S.BTN_CANCEL }}</button>
          <button type="button" class="tohfa-btn tohfa-btn-primary" [disabled]="!registerDraft.tag.trim() || !registerDraft.acquiredOn" (click)="submitRegister()">
            {{ S.BTN_REGISTER }}
          </button>
        </footer>
      </div>
    </div>

    <tohfa-farmer-livestock-saved-dialog
      *ngIf="savedAnimal() as s"
      [animalTitle]="title(s)"
      [livestockId]="s.record.livestockId"
      [sections]="sectionCount"
      (viewRecord)="closeSaved(s.id)"
      (closed)="closeSaved(s.id)"
    ></tohfa-farmer-livestock-saved-dialog>

    <tohfa-farmer-livestock-log-dialog
      *ngIf="logTarget() as l"
      [animalLabel]="logLabel(l)"
      [livestockType]="l.record.livestockType"
      [farmerName]="farmerName"
      [farmerCode]="farmerCode"
      (dismissed)="logTarget.set(null)"
      (confirmed)="onLogged(l.id, $event)"
    ></tohfa-farmer-livestock-log-dialog>

    <tohfa-farmer-livestock-end-dialog
      *ngIf="endTarget() as e"
      [animalLabel]="shortLabel(e)"
      [farmerName]="farmerName"
      [farmerCode]="farmerCode"
      (dismissed)="endTarget.set(null)"
      (confirmed)="onEnded(e.id, $event)"
    ></tohfa-farmer-livestock-end-dialog>
  `,
})
export class FarmerLivestockTabComponent {
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly locale = inject(LOCALE_ID);
  private readonly records = inject(FarmRecordsService);
  private readonly destroyRef = inject(DestroyRef);

  /** Shown in the End record modal's "Editing for …" banner. */
  @Input() farmerName = '';
  /** Farmer code, e.g. "FMR-00124", shown beside the name in the same banner. */
  @Input() farmerCode = '';
  /** The farmer's UUID: the herd is `GET /admin/farmers/{id}/livestock/animals`. Nothing is fetched without it. */
  @Input() set farmerId(value: string | null | undefined) {
    if (value) this.load(value);
  }
  readonly loading = signal(false);
  readonly loadError = signal(false);

  private load(farmerId: string): void {
    this.loading.set(true);
    this.loadError.set(false);
    this.records
      .listAnimals(farmerId)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (list) => {
          this.animals.set(list);
          this.loading.set(false);
        },
        error: () => {
          this.loadError.set(true);
          this.loading.set(false);
        },
      });
  }

  @Output() readonly fullPageEditChange = new EventEmitter<boolean>();

  readonly S = S;
  readonly sectionCount = SECTION_COUNT;
  readonly typeOptions = LIVESTOCK_TYPE_OPTIONS;
  readonly genderOptions = GENDER_OPTIONS;
  readonly sourceFarmOptions = SOURCE_FARM_OPTIONS;
  readonly organicOptions = ORGANIC_STATUS_OPTIONS;

  private readonly uid = nextLivestockId++;
  readonly ids = { heading: `lv-${this.uid}-heading`, card: `lv-${this.uid}-card-` };

  readonly view = signal<View>('list');
  readonly query = signal('');
  readonly filterOpen = signal(false);
  readonly statusFilter = signal<'ALL' | 'ACTIVE' | 'ENDED'>('ALL');
  readonly typeFilter = signal<string>('ALL');
  readonly registerOpen = signal(false);
  readonly animals = signal<readonly LivestockAnimal[]>([]);
  readonly editing = signal<LivestockAnimal | null>(null);
  readonly savedAnimal = signal<LivestockAnimal | null>(null);
  readonly endTarget = signal<LivestockAnimal | null>(null);
  readonly logTarget = signal<LivestockAnimal | null>(null);

  registerDraft = {
    livestockType: 'CATTLE',
    breed: 'Jersey',
    gender: 'FEMALE',
    tag: '',
    name: '',
    acquiredOn: '2026-10-27',
    sourceFarm: 'BORN_ON_FARM',
    organicStatus: 'ORGANIC',
    notes: '',
  };

  registerBreeds(): readonly { readonly value: string; readonly label: string }[] {
    return BREED_OPTIONS_BY_TYPE[this.registerDraft.livestockType] ?? [];
  }

  onRegisterTypeChange(type: string): void {
    const breeds = BREED_OPTIONS_BY_TYPE[type] ?? [];
    this.registerDraft.breed = breeds[0]?.value ?? '';
  }

  openRegisterDialog(): void {
    this.registerDraft = {
      livestockType: 'CATTLE',
      breed: BREED_OPTIONS_BY_TYPE['CATTLE']?.[0]?.value ?? 'Jersey',
      gender: 'FEMALE',
      tag: '',
      name: '',
      acquiredOn: '2026-10-27',
      sourceFarm: 'BORN_ON_FARM',
      organicStatus: 'ORGANIC',
      notes: '',
    };
    this.registerOpen.set(true);
  }

  submitRegister(): void {
    const tag = this.registerDraft.tag.trim();
    if (!tag || !this.registerDraft.acquiredOn) return;
    const base = this.animals()[0];
    const seq = this.animals().length + 1;
    const prefixMap: Record<string, string> = {
      CATTLE: 'COW',
      POULTRY: 'HEN',
      GOAT: 'GOAT',
      BUFFALO: 'BUF',
      SHEEP: 'SHP',
    };
    const codePrefix = prefixMap[this.registerDraft.livestockType] ?? 'COW';
    const livestockId = `${codePrefix}-${String(seq).padStart(2, '0')}`;
    const newAnimal: LivestockAnimal = {
      id: `anm-new-${Date.now()}`,
      animalId: `ANM-${String(seq).padStart(4, '0')}`,
      status: 'ACTIVE',
      productionLogCount: 0,
      latest: null,
      addedByFarmer: false,
      ended: null,
      record: {
        ...(base?.record ?? blankDraft()),
        livestockType: this.registerDraft.livestockType,
        livestockId,
        breed: this.registerDraft.breed,
        gender: this.registerDraft.gender,
        sourceFarm: this.registerDraft.sourceFarm,
        organicStatus: this.registerDraft.organicStatus,
        tag,
        name: this.registerDraft.name.trim(),
        acquiredOn: this.registerDraft.acquiredOn,
        basicNotes: this.registerDraft.notes.trim(),
        hasPhoto: true,
      },
    };
    this.animals.update((list) => [newAnimal, ...list]);
    this.registerOpen.set(false);
  }

  /** Client-side convenience filter over title, animal ID, tag, breed, status and type. */
  readonly visibleAnimals = computed(() => {
    const q = this.query().trim().toLowerCase();
    const st = this.statusFilter();
    const tp = this.typeFilter();
    return this.animals().filter((a) => {
      if (st !== 'ALL' && a.status !== st) return false;
      if (tp !== 'ALL' && a.record.livestockType !== tp) return false;
      if (!q) return true;
      return [this.title(a), a.animalId, a.record.tag, a.record.breed].some((field) => field.toLowerCase().includes(q));
    });
  });

  trackAnimal(_: number, a: LivestockAnimal): string {
    return a.id;
  }

  valueOf(event: Event): string {
    return (event.target as HTMLInputElement).value;
  }

  title(a: LivestockAnimal): string {
    return animalTitle(a.record);
  }

  shortLabel(a: LivestockAnimal): string {
    return S.animalShort(livestockTypeLabel(a.record.livestockType), a.record.livestockId);
  }

  date(iso: string): string {
    return iso ? formatLivestockDate(iso, this.locale) : S.DASH;
  }

  /** "12 litres of milk, 27 Oct 2026" */
  latest(a: LivestockAnimal): string {
    const l = a.latest;
    if (!l) return S.NO_PRODUCTION;
    const amount = S.productionAmount(String(l.quantity), productionUnit(l.product), optionLabel(PRODUCTION_TYPE_OPTIONS, l.product));
    return S.latestLine(amount, this.date(l.date));
  }

  openEdit(a: LivestockAnimal): void {
    this.editing.set(a);
    this.view.set('edit');
    this.fullPageEditChange.emit(true);
  }

  closeEdit(id: string): void {
    this.editing.set(null);
    this.view.set('list');
    this.fullPageEditChange.emit(false);
    this.focusCard(id);
  }

  onSaved(id: string, record: LivestockRecordDraft): void {
    const updated = this.replace(id, (a) => ({ ...a, record }));
    this.savedAnimal.set(updated);
  }

  closeSaved(id: string): void {
    this.savedAnimal.set(null);
    this.closeEdit(id);
  }

  logLabel(a: LivestockAnimal): string {
    return S.logAnimal(livestockTypeLabel(a.record.livestockType), a.record.livestockId, a.record.name.trim());
  }

  /** Local update only; the dialog returns focus to the Log Production button that opened it. */
  onLogged(id: string, entry: LivestockLogEvent): void {
    this.replace(id, (a) => ({
      ...a,
      productionLogCount: a.productionLogCount + 1,
      // The dialog only emits /^[1-9]\d{0,9}$/, so this is an exact integer, never a float parse.
      latest: { product: entry.product, quantity: Number(entry.quantity), date: entry.date },
    }));
    this.logTarget.set(null);
  }

  onEnded(id: string, event: LivestockEndEvent): void {
    this.replace(id, (a) => ({ ...a, status: 'ENDED', ended: event }));
    this.endTarget.set(null);
    // The End Record button that opened the modal is gone once the animal is ended.
    this.focusCard(id);
  }

  private replace(id: string, change: (a: LivestockAnimal) => LivestockAnimal): LivestockAnimal | null {
    let result: LivestockAnimal | null = null;
    this.animals.update((list) =>
      list.map((a) => {
        if (a.id !== id) return a;
        result = change(a);
        return result;
      }),
    );
    return result;
  }

  /** Runs after the dialog's own focus return, so the card heading wins. */
  private focusCard(id: string): void {
    setTimeout(() => this.host.nativeElement.querySelector<HTMLElement>(`#${this.ids.card}${id}`)?.focus());
  }
}
