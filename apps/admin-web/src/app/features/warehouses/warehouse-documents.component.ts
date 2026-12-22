/**
 * Warehouse Documents (route `/warehouses/:id/documents`).
 *
 * Displays KPI summary tiles, search + category/status/date filters, Upload Document modal,
 * the documents table (View, Download, and row menu actions), and Document Preview modal.
 */
import { CommonModule } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  HostListener,
  computed,
  inject,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, RouterLink } from '@angular/router';
import {
  DataTableCellDirective,
  DataTableComponent,
  type Column,
} from '../../shared/data-table/data-table.component';
import { WAREHOUSE_VIEW_STRINGS as S } from './warehouse-view.strings';
import { WAREHOUSE_VIEW_STYLES } from './warehouse-view.styles';
import { pageRange, paginate } from './warehouses-list.logic';

type DocCategory = 'LICENSE' | 'SAFETY' | 'PROPERTY' | 'COMPLIANCE' | 'INSURANCE';
type DocStatus = 'VERIFIED' | 'PENDING_REVIEW' | 'EXPIRING_SOON' | 'EXPIRED' | 'ARCHIVED';
type DateFilter = '' | '2026' | '2025' | 'EXPIRING';

interface WarehouseDocRow {
  id: string;
  name: string;
  category: DocCategory;
  referenceId: string;
  uploadedOn: string;
  expiryDate: string | null;
  status: DocStatus;
  uploadedBy: string;
  fileName: string;
}

const PAGE_SIZE = 6;

const CATEGORY_LABEL: Readonly<Record<DocCategory, string>> = {
  LICENSE: 'License',
  SAFETY: 'Safety Certificate',
  PROPERTY: 'Property Document',
  COMPLIANCE: 'Compliance Certificate',
  INSURANCE: 'Insurance',
};

const CATEGORY_TONE: Readonly<Record<DocCategory, string>> = {
  LICENSE: 'cat-license',
  SAFETY: 'cat-safety',
  PROPERTY: 'cat-property',
  COMPLIANCE: 'cat-compliance',
  INSURANCE: 'cat-insurance',
};

const STATUS_LABEL: Readonly<Record<DocStatus, string>> = {
  VERIFIED: 'Verified',
  PENDING_REVIEW: 'Pending Review',
  EXPIRING_SOON: 'Expiring Soon',
  EXPIRED: 'Expired',
  ARCHIVED: 'Archived',
};

const STATUS_TONE: Readonly<Record<DocStatus, string>> = {
  VERIFIED: 'tohfa-badge-success',
  PENDING_REVIEW: 'tohfa-badge-warning',
  EXPIRING_SOON: 'tohfa-badge-warning',
  EXPIRED: 'tohfa-badge-danger',
  ARCHIVED: 'tohfa-badge-neutral',
};

function initialDocuments(): WarehouseDocRow[] {
  return [
    { id: 'doc-1', name: 'Warehouse Trade License', category: 'LICENSE', referenceId: 'LIC-COO-2026-014', uploadedOn: '12 Sep 2026', expiryDate: '11 Sep 2027', status: 'VERIFIED', uploadedBy: 'Suresh', fileName: 'warehouse-trade-license.pdf' },
    { id: 'doc-2', name: 'Fire Safety Certificate', category: 'SAFETY', referenceId: 'FSC-COO-2026-008', uploadedOn: '18 Aug 2026', expiryDate: '30 Nov 2026', status: 'EXPIRING_SOON', uploadedBy: 'Suresh', fileName: 'fire-safety-certificate.pdf' },
    { id: 'doc-3', name: 'Building Ownership / Lease Agreement', category: 'PROPERTY', referenceId: 'PROP-COO-2026-003', uploadedOn: '02 Jul 2026', expiryDate: '01 Jul 2027', status: 'VERIFIED', uploadedBy: 'TOHFA Admin', fileName: 'building-lease-agreement.pdf' },
    { id: 'doc-4', name: 'FSSAI / Food Handling Certificate', category: 'COMPLIANCE', referenceId: 'FSSAI-COO-2026-021', uploadedOn: '15 Oct 2026', expiryDate: null, status: 'PENDING_REVIEW', uploadedBy: 'Suresh', fileName: 'fssai-food-handling.pdf' },
    { id: 'doc-5', name: 'Pest Control Certificate', category: 'SAFETY', referenceId: 'PC-COO-2026-006', uploadedOn: '20 Sep 2026', expiryDate: '20 Mar 2027', status: 'VERIFIED', uploadedBy: 'Suresh', fileName: 'pest-control-certificate.pdf' },
    { id: 'doc-6', name: 'Warehouse Insurance Policy', category: 'INSURANCE', referenceId: 'INS-COO-2026-002', uploadedOn: '05 Jan 2026', expiryDate: '04 Jan 2027', status: 'VERIFIED', uploadedBy: 'TOHFA Admin', fileName: 'warehouse-insurance-policy.pdf' },
    { id: 'doc-7', name: 'Organic Storage Compliance Certificate', category: 'COMPLIANCE', referenceId: 'ORG-COO-2026-019', uploadedOn: '14 Oct 2026', expiryDate: null, status: 'PENDING_REVIEW', uploadedBy: 'Suresh', fileName: 'organic-storage-compliance.pdf' },
    { id: 'doc-8', name: 'Cold Chain Calibration Report', category: 'SAFETY', referenceId: 'CAL-COO-2026-011', uploadedOn: '09 Aug 2026', expiryDate: '08 Aug 2027', status: 'VERIFIED', uploadedBy: 'Suresh', fileName: 'cold-chain-calibration.pdf' },
    { id: 'doc-9', name: 'Electrical Safety Audit Certificate', category: 'SAFETY', referenceId: 'ESA-COO-2026-004', uploadedOn: '28 Jun 2026', expiryDate: '27 Jun 2027', status: 'VERIFIED', uploadedBy: 'TOHFA Admin', fileName: 'electrical-safety-audit.pdf' },
    { id: 'doc-10', name: 'Weights & Measures Verification', category: 'COMPLIANCE', referenceId: 'WMV-COO-2026-015', uploadedOn: '19 May 2026', expiryDate: '18 May 2027', status: 'VERIFIED', uploadedBy: 'Suresh', fileName: 'weights-measures-verification.pdf' },
    { id: 'doc-11', name: 'Municipal Property Tax Receipt', category: 'PROPERTY', referenceId: 'TAX-COO-2026-007', uploadedOn: '10 Apr 2026', expiryDate: '31 Mar 2027', status: 'VERIFIED', uploadedBy: 'TOHFA Admin', fileName: 'municipal-property-tax.pdf' },
    { id: 'doc-12', name: 'Stock Transit Insurance Addendum', category: 'INSURANCE', referenceId: 'INS-COO-2026-009', uploadedOn: '22 Mar 2026', expiryDate: '21 Mar 2027', status: 'VERIFIED', uploadedBy: 'TOHFA Admin', fileName: 'stock-transit-insurance.pdf' },
  ];
}

@Component({
  selector: 'tohfa-warehouse-documents',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterLink, DataTableComponent, DataTableCellDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [
    WAREHOUSE_VIEW_STYLES,
    `
      .kpi-verified {
        background: var(--ok-bg);
        border-color: var(--ok-bd);
      }
      .kpi-pending {
        background: var(--warn-bg);
        border-color: var(--warn-bd);
      }
      .kpi-expiring {
        background: var(--err-bg);
        border-color: var(--err-bd);
      }
      .kpi-verified .kpi-chip,
      .kpi-pending .kpi-chip,
      .kpi-expiring .kpi-chip {
        background: var(--tohfa-surface);
      }
      .kpi-verified .kpi-label,
      .kpi-verified .kpi-value,
      .kpi-verified .kpi-chip {
        color: var(--ok);
      }
      .kpi-pending .kpi-label,
      .kpi-pending .kpi-value,
      .kpi-pending .kpi-chip {
        color: var(--tohfa-amber-active);
      }
      .kpi-expiring .kpi-label,
      .kpi-expiring .kpi-value,
      .kpi-expiring .kpi-chip {
        color: var(--err);
      }

      .filter-bar {
        display: grid;
        grid-template-columns: minmax(0, 1.8fr) repeat(3, minmax(0, 1fr)) auto;
        align-items: center;
        gap: var(--space-10);
      }
      .filter-bar .search {
        min-width: 0;
      }
      .upload-btn {
        min-height: var(--tohfa-min-touch-target);
        padding: 0 var(--space-16);
        border-radius: var(--tohfa-radius-button);
        white-space: nowrap;
      }

      .doc-chip {
        background: var(--err-bg);
        color: var(--err);
      }
      .cat-pill {
        white-space: nowrap;
      }
      .cat-license {
        background: var(--info-bg);
        border-color: var(--info-bd, var(--tohfa-border));
        color: var(--info);
      }
      .cat-safety {
        background: var(--purple-bg);
        border-color: var(--purple-bd, var(--tohfa-border));
        color: var(--purple);
      }
      .cat-property {
        background: var(--warn-bg);
        border-color: var(--warn-bd);
        color: var(--tohfa-amber-active);
      }
      .cat-compliance {
        background: var(--ok-bg);
        border-color: var(--ok-bd);
        color: var(--ok);
      }
      .cat-insurance {
        background: var(--tohfa-amber-tint);
        border-color: var(--tohfa-amber-border);
        color: var(--tohfa-brown);
      }

      .row-actions {
        position: relative;
      }
      .action-plain {
        min-height: var(--space-32);
        padding: 0 var(--space-10);
        border: var(--border-card);
        border-radius: var(--r-sm);
        background: var(--tohfa-surface);
        color: var(--tohfa-ink);
        font-size: var(--fs-cap);
        font-weight: var(--fw-semi);
      }
      .action-plain:hover {
        background: var(--tohfa-page);
      }
      .menu-btn {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        width: var(--space-32);
        height: var(--space-32);
        padding: 0;
        border: none;
        border-radius: var(--r-xs);
        background: transparent;
        color: var(--tohfa-slate);
        cursor: pointer;
      }
      .menu-btn:hover {
        background: var(--tohfa-page);
        color: var(--tohfa-ink);
      }
      .action-menu {
        position: absolute;
        right: 0;
        top: calc(100% + var(--space-4));
        z-index: 4;
        min-width: 150px;
        padding: var(--space-4);
        display: flex;
        flex-direction: column;
        background: var(--tohfa-surface);
        border: var(--border-card);
        border-radius: var(--r-md);
        box-shadow: var(--shadow-card);
      }
      .action-menu button {
        width: 100%;
        padding: var(--space-8) var(--space-12);
        border: none;
        border-radius: var(--r-sm);
        background: transparent;
        color: var(--tohfa-ink);
        text-align: left;
        font-family: var(--font);
        font-size: var(--fs-dense);
        font-weight: var(--fw-semi);
        cursor: pointer;
      }
      .action-menu button:hover {
        background: var(--tohfa-amber-tint);
      }

      /* Modals */
      .modal-head {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: var(--space-12);
        margin-bottom: var(--space-14);
      }
      .modal-title {
        margin: 0;
        font-size: var(--fs-title-dialog);
        font-weight: var(--fw-xbold);
      }
      .modal-grid {
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: var(--space-12);
        margin-bottom: var(--space-16);
      }
      .modal-field {
        display: flex;
        flex-direction: column;
        gap: var(--space-4);
      }
      .modal-field.full {
        grid-column: 1 / -1;
      }
      .modal-label {
        font-size: var(--fs-badge);
        font-weight: var(--fw-semi);
        color: var(--tohfa-slate);
      }
      .modal-val {
        font-size: var(--fs-dense);
        font-weight: var(--fw-bold);
      }
      .preview-box {
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        gap: var(--space-6);
        padding: var(--space-20);
        margin-bottom: var(--space-16);
        border: var(--border-dropzone);
        border-radius: var(--r-md);
        background: var(--tohfa-page);
        text-align: center;
      }
      .preview-box .icon {
        font-size: var(--icon-nav);
        color: var(--tohfa-brown);
      }
      .modal-actions {
        display: flex;
        justify-content: flex-end;
        gap: var(--space-10);
      }
      .modal-actions .tohfa-btn {
        min-height: var(--tohfa-min-touch-target);
        border-radius: var(--tohfa-radius-button);
      }
      .field-error {
        margin: 0;
        font-size: var(--fs-cap);
        color: var(--err);
      }

      @media (max-width: 1100px) {
        .filter-bar {
          grid-template-columns: repeat(2, minmax(0, 1fr));
        }
      }
    `,
  ],
  template: `
    <header class="page-head">
      <div class="head-title">
        <a
          class="back-tile"
          [routerLink]="backRoute"
          [attr.aria-label]="S.BACK_TO_PROFILE"
          [attr.title]="S.BACK_TO_PROFILE"
        >
          <span class="material-symbols-outlined icon" aria-hidden="true">arrow_back</span>
        </a>
        <span class="head-chip" aria-hidden="true">
          <span class="material-symbols-outlined icon">description</span>
        </span>
        <h1 class="page-title">{{ S.DOCUMENTS_TITLE }}</h1>
      </div>
    </header>

    <ul class="kpis" [attr.aria-label]="S.DOC_KPI_REGION">
      <li class="kpi tone-amber">
        <span class="kpi-chip" aria-hidden="true"><span class="material-symbols-outlined icon">description</span></span>
        <span>
          <span class="kpi-label">Total Documents</span>
          <span class="kpi-value">{{ kpis().total }}</span>
        </span>
      </li>
      <li class="kpi kpi-verified">
        <span class="kpi-chip" aria-hidden="true"><span class="material-symbols-outlined icon">check_circle</span></span>
        <span>
          <span class="kpi-label">Verified</span>
          <span class="kpi-value">{{ kpis().verified }}</span>
        </span>
      </li>
      <li class="kpi kpi-pending">
        <span class="kpi-chip" aria-hidden="true"><span class="material-symbols-outlined icon">schedule</span></span>
        <span>
          <span class="kpi-label">Pending Review</span>
          <span class="kpi-value">{{ kpis().pending }}</span>
        </span>
      </li>
      <li class="kpi kpi-expiring">
        <span class="kpi-chip" aria-hidden="true"><span class="material-symbols-outlined icon">warning</span></span>
        <span>
          <span class="kpi-label">Expiring Soon</span>
          <span class="kpi-value">{{ kpis().expiring }}</span>
        </span>
      </li>
    </ul>

    <div class="filter-bar">
      <div class="search">
        <span class="material-symbols-outlined icon" aria-hidden="true">search</span>
        <label class="visually-hidden" for="doc-search">{{ S.DOC_SEARCH_LABEL }}</label>
        <input
          id="doc-search"
          type="search"
          class="tohfa-input"
          placeholder="Search document name or type..."
          [ngModel]="query()"
          (ngModelChange)="onSearch($event)"
        />
      </div>

      <label class="visually-hidden" for="doc-category">Category</label>
      <select id="doc-category" class="tohfa-input" [ngModel]="category()" (ngModelChange)="setCategory($event)">
        <option value="">All Categories</option>
        <option *ngFor="let c of categories" [value]="c">{{ categoryLabel(c) }}</option>
      </select>

      <label class="visually-hidden" for="doc-status">Status</label>
      <select id="doc-status" class="tohfa-input" [ngModel]="status()" (ngModelChange)="setStatus($event)">
        <option value="">All Statuses</option>
        <option *ngFor="let st of statuses" [value]="st">{{ statusLabel(st) }}</option>
      </select>

      <label class="visually-hidden" for="doc-date">Date range</label>
      <select id="doc-date" class="tohfa-input" [ngModel]="dateFilter()" (ngModelChange)="setDateFilter($event)">
        <option value="">All Dates</option>
        <option value="2026">Uploaded in 2026</option>
        <option value="2025">Uploaded in 2025</option>
        <option value="EXPIRING">Has Expiry Date</option>
      </select>

      <button type="button" class="tohfa-btn tohfa-btn-primary upload-btn" (click)="openUpload()">
        <span class="material-symbols-outlined icon" aria-hidden="true">upload</span>Upload Document
      </button>
    </div>

    <p class="tohfa-banner tohfa-banner-success" *ngIf="notice() as msg" role="status">{{ msg }}</p>

    <tohfa-data-table
      [columns]="columns"
      [headerTint]="true"
      [iconPager]="true"
      [alwaysShowPager]="true"
      [rows]="tableRows()"
      [total]="filtered().length"
      [page]="page()"
      [pageSize]="pageSize"
      [footerLabel]="footer()"
      [prevLabel]="S.PREV_PAGE"
      [nextLabel]="S.NEXT_PAGE"
      emptyMessage="No documents match the selected filters."
      (pageChange)="page.set($event)"
    >
      <ng-template tohfaCell="name" let-row>
        <span class="name-cell">
          <span class="row-chip doc-chip" aria-hidden="true"><span class="material-symbols-outlined icon">picture_as_pdf</span></span>
          <span class="strong">{{ row.name }}</span>
        </span>
      </ng-template>
      <ng-template tohfaCell="category" let-row>
        <span class="tohfa-badge tohfa-badge-sm cat-pill" [ngClass]="categoryTone(row.category)">
          {{ categoryLabel(row.category) }}
        </span>
      </ng-template>
      <ng-template tohfaCell="referenceId" let-row>{{ row.referenceId }}</ng-template>
      <ng-template tohfaCell="uploadedOn" let-row>{{ row.uploadedOn }}</ng-template>
      <ng-template tohfaCell="expiryDate" let-row>{{ row.expiryDate ?? '—' }}</ng-template>
      <ng-template tohfaCell="status" let-row>
        <span class="tohfa-badge tohfa-badge-sm status" [ngClass]="statusTone(row.status)">
          {{ statusLabel(row.status) }}
        </span>
      </ng-template>
      <ng-template tohfaCell="uploadedBy" let-row>{{ row.uploadedBy }}</ng-template>
      <ng-template tohfaCell="id" let-row>
        <span class="row-actions" (click)="$event.stopPropagation()">
          <button type="button" class="tohfa-btn action-plain" (click)="openView(asDoc(row))">
            <span class="material-symbols-outlined icon" aria-hidden="true">visibility</span>View
          </button>
          <button type="button" class="tohfa-btn action-plain" (click)="download(asDoc(row))">
            <span class="material-symbols-outlined icon" aria-hidden="true">download</span>Download
          </button>
          <button
            type="button"
            class="menu-btn"
            aria-label="More actions"
            [attr.aria-expanded]="openMenuId() === asText(row.id)"
            (click)="toggleMenu(asText(row.id))"
          >
            <span class="material-symbols-outlined icon" aria-hidden="true">more_vert</span>
          </button>
          <div class="action-menu" *ngIf="openMenuId() === asText(row.id)" role="menu">
            <button type="button" role="menuitem" (click)="openView(asDoc(row))">View Details</button>
            <button type="button" role="menuitem" (click)="download(asDoc(row))">Download PDF</button>
            <button *ngIf="asDoc(row).status !== 'VERIFIED'" type="button" role="menuitem" (click)="markVerified(asDoc(row))">
              Mark Verified
            </button>
            <button *ngIf="asDoc(row).status !== 'ARCHIVED'" type="button" role="menuitem" (click)="archiveDoc(asDoc(row))">
              Archive Document
            </button>
          </div>
        </span>
      </ng-template>
    </tohfa-data-table>

    <!-- View Document Modal -->
    <div class="tohfa-dialog-scrim" *ngIf="viewingDoc() as doc" (click)="viewingDoc.set(null)">
      <div class="tohfa-dialog" role="dialog" aria-modal="true" aria-labelledby="doc-view-title" (click)="$event.stopPropagation()">
        <div class="modal-head">
          <h2 class="modal-title" id="doc-view-title">{{ doc.name }}</h2>
          <button type="button" class="tohfa-btn action-plain" (click)="viewingDoc.set(null)">Close</button>
        </div>
        <div class="preview-box">
          <span class="material-symbols-outlined icon" aria-hidden="true">picture_as_pdf</span>
          <span class="strong">{{ doc.fileName }}</span>
          <span class="sub">Reference: {{ doc.referenceId }}</span>
        </div>
        <div class="modal-grid">
          <div class="modal-field">
            <span class="modal-label">Document Type</span>
            <span class="modal-val">{{ categoryLabel(doc.category) }}</span>
          </div>
          <div class="modal-field">
            <span class="modal-label">Status</span>
            <span class="modal-val">{{ statusLabel(doc.status) }}</span>
          </div>
          <div class="modal-field">
            <span class="modal-label">Uploaded On</span>
            <span class="modal-val">{{ doc.uploadedOn }}</span>
          </div>
          <div class="modal-field">
            <span class="modal-label">Expiry Date</span>
            <span class="modal-val">{{ doc.expiryDate ?? '—' }}</span>
          </div>
          <div class="modal-field full">
            <span class="modal-label">Uploaded By</span>
            <span class="modal-val">{{ doc.uploadedBy }}</span>
          </div>
        </div>
        <div class="modal-actions">
          <button type="button" class="tohfa-btn tohfa-btn-cancel" (click)="viewingDoc.set(null)">Close</button>
          <button type="button" class="tohfa-btn tohfa-btn-primary" (click)="download(doc)">
            <span class="material-symbols-outlined icon" aria-hidden="true">download</span>Download
          </button>
        </div>
      </div>
    </div>

    <!-- Upload Document Modal -->
    <div class="tohfa-dialog-scrim" *ngIf="uploadOpen()" (click)="uploadOpen.set(false)">
      <div class="tohfa-dialog" role="dialog" aria-modal="true" aria-labelledby="doc-upload-title" (click)="$event.stopPropagation()">
        <div class="modal-head">
          <h2 class="modal-title" id="doc-upload-title">Upload Document</h2>
          <button type="button" class="tohfa-btn action-plain" (click)="uploadOpen.set(false)">Close</button>
        </div>
        <div class="modal-grid">
          <div class="modal-field full">
            <label class="modal-label" for="up-name">Document Name *</label>
            <input id="up-name" class="tohfa-input" placeholder="e.g., Cold Storage Inspection Certificate" [(ngModel)]="draftName" />
          </div>
          <div class="modal-field">
            <label class="modal-label" for="up-cat">Document Type</label>
            <select id="up-cat" class="tohfa-input" [(ngModel)]="draftCategory">
              <option *ngFor="let c of categories" [value]="c">{{ categoryLabel(c) }}</option>
            </select>
          </div>
          <div class="modal-field">
            <label class="modal-label" for="up-ref">Reference / ID *</label>
            <input id="up-ref" class="tohfa-input" placeholder="e.g., LIC-COO-2026-030" [(ngModel)]="draftRef" />
          </div>
          <div class="modal-field">
            <label class="modal-label" for="up-expiry">Expiry Date</label>
            <input id="up-expiry" type="date" class="tohfa-input" [(ngModel)]="draftExpiry" />
          </div>
          <div class="modal-field">
            <label class="modal-label" for="up-file">File (PDF / JPG / PNG)</label>
            <input id="up-file" type="file" class="tohfa-input" accept=".pdf,.jpg,.jpeg,.png" (change)="onFilePicked($event)" />
          </div>
          <p class="field-error full" *ngIf="uploadError() as err">{{ err }}</p>
        </div>
        <div class="modal-actions">
          <button type="button" class="tohfa-btn tohfa-btn-cancel" (click)="uploadOpen.set(false)">Cancel</button>
          <button type="button" class="tohfa-btn tohfa-btn-primary" (click)="submitUpload()">
            <span class="material-symbols-outlined icon" aria-hidden="true">upload</span>Upload Document
          </button>
        </div>
      </div>
    </div>
  `,
})
export class WarehouseDocumentsComponent {
  private readonly route = inject(ActivatedRoute);

  readonly S = S;
  readonly pageSize = PAGE_SIZE;
  readonly id = this.route.snapshot.paramMap.get('id') ?? '';
  readonly backRoute = this.id !== '' ? ['/warehouses', this.id] : ['/warehouses'];

  readonly categories: readonly DocCategory[] = ['LICENSE', 'SAFETY', 'PROPERTY', 'COMPLIANCE', 'INSURANCE'];
  readonly statuses: readonly DocStatus[] = ['VERIFIED', 'PENDING_REVIEW', 'EXPIRING_SOON', 'EXPIRED', 'ARCHIVED'];

  readonly columns: readonly Column[] = [
    { key: 'name', header: 'DOCUMENT NAME' },
    { key: 'category', header: 'DOCUMENT TYPE' },
    { key: 'referenceId', header: 'REFERENCE / ID' },
    { key: 'uploadedOn', header: 'UPLOADED ON' },
    { key: 'expiryDate', header: 'EXPIRY DATE' },
    { key: 'status', header: 'STATUS' },
    { key: 'uploadedBy', header: 'UPLOADED BY' },
    { key: 'id', header: 'ACTIONS' },
  ];

  readonly docs = signal<readonly WarehouseDocRow[]>(initialDocuments());
  readonly query = signal('');
  readonly category = signal<DocCategory | ''>('');
  readonly status = signal<DocStatus | ''>('');
  readonly dateFilter = signal<DateFilter>('');
  readonly page = signal(1);

  readonly viewingDoc = signal<WarehouseDocRow | null>(null);
  readonly openMenuId = signal<string | null>(null);
  readonly notice = signal<string | null>(null);

  readonly uploadOpen = signal(false);
  readonly uploadError = signal<string | null>(null);
  draftName = '';
  draftCategory: DocCategory = 'LICENSE';
  draftRef = '';
  draftExpiry = '';
  draftFileName = '';

  readonly kpis = computed(() => {
    const active = this.docs().filter((d) => d.status !== 'ARCHIVED');
    return {
      total: active.length,
      verified: active.filter((d) => d.status === 'VERIFIED').length,
      pending: active.filter((d) => d.status === 'PENDING_REVIEW').length,
      expiring: active.filter((d) => d.status === 'EXPIRING_SOON').length,
    };
  });

  readonly filtered = computed(() => {
    const q = this.query().trim().toLowerCase();
    const cat = this.category();
    const st = this.status();
    const df = this.dateFilter();
    return this.docs().filter((d) => {
      if (st !== '' ? d.status !== st : d.status === 'ARCHIVED') return false;
      if (cat !== '' && d.category !== cat) return false;
      if (df === '2026' && !d.uploadedOn.includes('2026')) return false;
      if (df === '2025' && !d.uploadedOn.includes('2025')) return false;
      if (df === 'EXPIRING' && d.expiryDate === null) return false;
      if (q !== '') {
        const typeText = CATEGORY_LABEL[d.category].toLowerCase();
        if (!d.name.toLowerCase().includes(q) && !d.referenceId.toLowerCase().includes(q) && !typeText.includes(q)) {
          return false;
        }
      }
      return true;
    });
  });

  readonly tableRows = computed(() => paginate(this.filtered(), this.page(), PAGE_SIZE) as unknown as Record<string, unknown>[]);

  readonly footer = computed(() => {
    const { first, last } = pageRange(this.filtered().length, this.page(), PAGE_SIZE);
    return S.docFooter(first, last, this.filtered().length);
  });

  @HostListener('document:click')
  closeMenu(): void {
    if (this.openMenuId() !== null) this.openMenuId.set(null);
  }

  onSearch(value: string): void {
    this.query.set(value);
    this.page.set(1);
  }

  setCategory(value: DocCategory | ''): void {
    this.category.set(value);
    this.page.set(1);
  }

  setStatus(value: DocStatus | ''): void {
    this.status.set(value);
    this.page.set(1);
  }

  setDateFilter(value: DateFilter): void {
    this.dateFilter.set(value);
    this.page.set(1);
  }

  toggleMenu(id: string): void {
    this.openMenuId.set(this.openMenuId() === id ? null : id);
  }

  openView(doc: WarehouseDocRow): void {
    this.openMenuId.set(null);
    this.viewingDoc.set(doc);
  }

  download(doc: WarehouseDocRow): void {
    this.openMenuId.set(null);
    const summary = `Document: ${doc.name}\nType: ${CATEGORY_LABEL[doc.category]}\nReference: ${doc.referenceId}\nUploaded On: ${doc.uploadedOn}\nExpiry Date: ${doc.expiryDate ?? '—'}\nStatus: ${STATUS_LABEL[doc.status]}\nUploaded By: ${doc.uploadedBy}\n`;
    const blob = new Blob([summary], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${doc.referenceId.toLowerCase()}.txt`;
    a.click();
    URL.revokeObjectURL(url);
    this.notice.set(`Downloaded ${doc.name} (${doc.referenceId}).`);
  }

  markVerified(doc: WarehouseDocRow): void {
    this.openMenuId.set(null);
    this.docs.update((list) => list.map((d) => (d.id === doc.id ? { ...d, status: 'VERIFIED' } : d)));
    this.notice.set(`${doc.name} marked as Verified.`);
  }

  archiveDoc(doc: WarehouseDocRow): void {
    this.openMenuId.set(null);
    this.docs.update((list) => list.map((d) => (d.id === doc.id ? { ...d, status: 'ARCHIVED' } : d)));
    this.notice.set(`${doc.name} archived.`);
  }

  openUpload(): void {
    this.draftName = '';
    this.draftCategory = 'LICENSE';
    this.draftRef = '';
    this.draftExpiry = '';
    this.draftFileName = '';
    this.uploadError.set(null);
    this.uploadOpen.set(true);
  }

  onFilePicked(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    this.draftFileName = file ? file.name : '';
  }

  submitUpload(): void {
    const name = this.draftName.trim();
    const ref = this.draftRef.trim();
    if (name === '' || ref === '') {
      this.uploadError.set('Enter both document name and reference ID.');
      return;
    }
    const now = new Date();
    const uploadedOn = now.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
    const expiryDate = this.draftExpiry
      ? new Date(`${this.draftExpiry}T00:00:00`).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })
      : null;
    const next: WarehouseDocRow = {
      id: `doc-${Date.now()}`,
      name,
      category: this.draftCategory,
      referenceId: ref,
      uploadedOn,
      expiryDate,
      status: 'PENDING_REVIEW',
      uploadedBy: 'Super Admin',
      fileName: this.draftFileName || `${ref.toLowerCase()}.pdf`,
    };
    this.docs.update((list) => [next, ...list]);
    this.page.set(1);
    this.uploadOpen.set(false);
    this.notice.set(`Uploaded ${name} (${ref}).`);
  }

  categoryLabel(value: unknown): string {
    return typeof value === 'string' && value in CATEGORY_LABEL ? CATEGORY_LABEL[value as DocCategory] : S.DASH;
  }

  categoryTone(value: unknown): string {
    return typeof value === 'string' && value in CATEGORY_TONE ? CATEGORY_TONE[value as DocCategory] : '';
  }

  statusLabel(value: unknown): string {
    return typeof value === 'string' && value in STATUS_LABEL ? STATUS_LABEL[value as DocStatus] : S.DASH;
  }

  statusTone(value: unknown): string {
    return typeof value === 'string' && value in STATUS_TONE ? STATUS_TONE[value as DocStatus] : 'tohfa-badge-neutral';
  }

  asText(value: unknown): string {
    return typeof value === 'string' ? value : '';
  }

  asDoc(value: unknown): WarehouseDocRow {
    return value as WarehouseDocRow;
  }
}
