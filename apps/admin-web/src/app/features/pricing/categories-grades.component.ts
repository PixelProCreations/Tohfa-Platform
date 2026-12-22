import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, EventEmitter, Output, computed, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';

export interface CategoryItem {
  id: string;
  name: string;
  description: string;
  linkedProducts: string;
  availableGrades: string[];
  status: 'Active' | 'Inactive';
  updated: string;
  associatedProductsList: {
    name: string;
    code: string;
    grades: string;
    status: 'Active';
    updated: string;
  }[];
}

export const INITIAL_CATEGORIES: CategoryItem[] = [
  {
    id: 'CAT-001',
    name: 'Vegetables',
    description: 'Fresh vegetable produce',
    linkedProducts: 'Tomato, Beans, Cabbage, Carrot, Potato',
    availableGrades: ['G1', 'G2', 'G3'],
    status: 'Active',
    updated: '12 Sep 2026',
    associatedProductsList: [
      { name: 'Tomato', code: 'VEG-001', grades: 'Grade 1, Grade 2, Grade 3', status: 'Active', updated: '12 Sep 2026' },
      { name: 'Beans', code: 'VEG-002', grades: 'Grade 1, Grade 2', status: 'Active', updated: '10 Sep 2026' },
      { name: 'Cabbage', code: 'VEG-003', grades: 'Grade 1, Grade 2', status: 'Active', updated: '08 Sep 2026' },
      { name: 'Carrot', code: 'VEG-004', grades: 'Grade 1, Grade 2', status: 'Active', updated: '07 Sep 2026' },
      { name: 'Potato', code: 'VEG-005', grades: 'Grade 1, Grade 2, Grade 3', status: 'Active', updated: '06 Sep 2026' },
      { name: 'Garlic', code: 'VEG-006', grades: 'Grade 1, Grade 2', status: 'Active', updated: '05 Sep 2026' },
      { name: 'Onion', code: 'VEG-007', grades: 'Grade 1, Grade 2', status: 'Active', updated: '04 Sep 2026' },
    ],
  },
  {
    id: 'CAT-002',
    name: 'Fruits',
    description: 'Fresh seasonal fruits',
    linkedProducts: 'Apple, Orange, Mango, Banana, Strawberry',
    availableGrades: ['G1', 'G2', 'G3'],
    status: 'Active',
    updated: '10 Sep 2026',
    associatedProductsList: [
      { name: 'Apple', code: 'FRU-001', grades: 'Grade 1, Grade 2, Grade 3', status: 'Active', updated: '10 Sep 2026' },
      { name: 'Orange', code: 'FRU-002', grades: 'Grade 1, Grade 2', status: 'Active', updated: '09 Sep 2026' },
      { name: 'Mango', code: 'FRU-003', grades: 'Grade 1, Grade 2', status: 'Active', updated: '08 Sep 2026' },
    ],
  },
  {
    id: 'CAT-003',
    name: 'Spices',
    description: 'Dried spices and seasonings',
    linkedProducts: 'Turmeric, Pepper, Cardamom, Clove',
    availableGrades: ['G1', 'G2'],
    status: 'Active',
    updated: '08 Sep 2026',
    associatedProductsList: [
      { name: 'Turmeric', code: 'SPI-001', grades: 'Grade 1, Grade 2', status: 'Active', updated: '08 Sep 2026' },
      { name: 'Pepper', code: 'SPI-002', grades: 'Grade 1, Grade 2', status: 'Active', updated: '07 Sep 2026' },
    ],
  },
  {
    id: 'CAT-004',
    name: 'Grains & Cereals',
    description: 'Whole grains and millets',
    linkedProducts: 'Rice, Ragi, Wheat, Maize',
    availableGrades: ['G1', 'G2'],
    status: 'Active',
    updated: '07 Sep 2026',
    associatedProductsList: [
      { name: 'Rice', code: 'GRA-001', grades: 'Grade 1, Grade 2', status: 'Active', updated: '07 Sep 2026' },
      { name: 'Ragi', code: 'GRA-002', grades: 'Grade 1, Grade 2', status: 'Active', updated: '06 Sep 2026' },
    ],
  },
  {
    id: 'CAT-005',
    name: 'Pulses & Legumes',
    description: 'Dried pulses and beans',
    linkedProducts: 'Green Gram, Black Gram, Chickpeas',
    availableGrades: ['G1', 'G2'],
    status: 'Active',
    updated: '06 Sep 2026',
    associatedProductsList: [
      { name: 'Green Gram', code: 'PUL-001', grades: 'Grade 1, Grade 2', status: 'Active', updated: '06 Sep 2026' },
      { name: 'Black Gram', code: 'PUL-002', grades: 'Grade 1, Grade 2', status: 'Active', updated: '05 Sep 2026' },
    ],
  },
  {
    id: 'CAT-006',
    name: 'Dairy Products',
    description: 'Fresh dairy products',
    linkedProducts: 'Milk, Curd, Butter, Paneer',
    availableGrades: ['G1', 'G2'],
    status: 'Active',
    updated: '05 Sep 2026',
    associatedProductsList: [
      { name: 'Milk', code: 'DAI-001', grades: 'Grade 1, Grade 2', status: 'Active', updated: '05 Sep 2026' },
      { name: 'Curd', code: 'DAI-002', grades: 'Grade 1, Grade 2', status: 'Active', updated: '04 Sep 2026' },
    ],
  },
  {
    id: 'CAT-007',
    name: 'Oilseeds & Oils',
    description: 'Traditional oils and oilseeds',
    linkedProducts: 'Groundnut Oil, Sesame Oil, Coconut Oil',
    availableGrades: ['G1', 'G2'],
    status: 'Active',
    updated: '04 Sep 2026',
    associatedProductsList: [
      { name: 'Groundnut Oil', code: 'OIL-001', grades: 'Grade 1, Grade 2', status: 'Active', updated: '04 Sep 2026' },
    ],
  },
  {
    id: 'CAT-008',
    name: 'Herbs & Greens',
    description: 'Fresh herbs and leafy greens',
    linkedProducts: 'Mint, Coriander, Spinach, Lettuce',
    availableGrades: ['G1', 'G2', 'G3'],
    status: 'Active',
    updated: '03 Sep 2026',
    associatedProductsList: [
      { name: 'Mint', code: 'HRB-001', grades: 'Grade 1, Grade 2', status: 'Active', updated: '03 Sep 2026' },
      { name: 'Coriander', code: 'HRB-002', grades: 'Grade 1, Grade 2', status: 'Active', updated: '02 Sep 2026' },
    ],
  },
  {
    id: 'CAT-009',
    name: 'Root Vegetables',
    description: 'Fresh root crops',
    linkedProducts: 'Beetroot, Radish, Ginger, Garlic',
    availableGrades: ['G1', 'G2'],
    status: 'Active',
    updated: '02 Sep 2026',
    associatedProductsList: [
      { name: 'Beetroot', code: 'ROT-001', grades: 'Grade 1, Grade 2', status: 'Active', updated: '02 Sep 2026' },
      { name: 'Radish', code: 'ROT-002', grades: 'Grade 1, Grade 2', status: 'Active', updated: '01 Sep 2026' },
    ],
  },
  {
    id: 'CAT-010',
    name: 'Flowers',
    description: 'Fresh cut flowers',
    linkedProducts: 'Rose, Marigold, Jasmine',
    availableGrades: ['G1', 'G2'],
    status: 'Active',
    updated: '01 Sep 2026',
    associatedProductsList: [
      { name: 'Rose', code: 'FLW-001', grades: 'Grade 1, Grade 2', status: 'Active', updated: '01 Sep 2026' },
    ],
  },
  {
    id: 'CAT-011',
    name: 'Nuts & Dry Fruits',
    description: 'Dried nuts and fruits',
    linkedProducts: 'Almond, Cashew, Walnut, Raisin',
    availableGrades: ['G1', 'G2'],
    status: 'Active',
    updated: '30 Aug 2026',
    associatedProductsList: [
      { name: 'Almond', code: 'NUT-001', grades: 'Grade 1, Grade 2', status: 'Active', updated: '30 Aug 2026' },
    ],
  },
  {
    id: 'CAT-012',
    name: 'Honey & Sweeteners',
    description: 'Natural sweeteners',
    linkedProducts: 'Honey, Jaggery',
    availableGrades: ['G1', 'G2'],
    status: 'Active',
    updated: '28 Aug 2026',
    associatedProductsList: [
      { name: 'Honey', code: 'SWT-001', grades: 'Grade 1, Grade 2', status: 'Active', updated: '28 Aug 2026' },
    ],
  },
];

@Component({
  selector: 'tohfa-categories-grades',
  standalone: true,
  imports: [CommonModule, FormsModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: [
    `
      :host {
        display: block;
        font-family: var(--font, 'Poppins', sans-serif);
      }

      .container {
        display: flex;
        flex-direction: column;
        gap: 20px;
      }

      /* Header */
      .page-header {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 16px;
        flex-wrap: wrap;
      }

      .header-title-group {
        display: flex;
        align-items: center;
        gap: 14px;
      }

      .category-icon-badge {
        width: 44px;
        height: 44px;
        background: #fdf3dc;
        border-radius: 10px;
        display: flex;
        align-items: center;
        justify-content: center;
        border: 1px solid #fae1b8;
        color: var(--tohfa-amber, #e48932);
        flex-shrink: 0;
      }

      .title-subtitle {
        display: flex;
        flex-direction: column;
        gap: 2px;
      }

      .page-title {
        font-size: 24px;
        font-weight: 700;
        color: var(--tohfa-ink, #1d2420);
        margin: 0;
        letter-spacing: -0.3px;
      }

      .page-subtitle {
        font-size: 13px;
        color: var(--tohfa-slate, #5c6b63);
        margin: 0;
      }

      .back-btn {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        background: var(--tohfa-surface, #ffffff);
        border: 1px solid var(--tohfa-border, #e4e0d3);
        border-radius: 9px;
        padding: 9px 15px;
        font-family: inherit;
        font-size: 13px;
        font-weight: 600;
        color: var(--tohfa-slate, #5c6b63);
        cursor: pointer;
        transition: all 0.15s ease;
      }

      .back-btn:hover {
        background: var(--tohfa-amber-tint, #fbeede);
        color: var(--tohfa-amber, #e48932);
        border-color: var(--tohfa-amber-border, #f6d9b3);
      }

      .back-btn .material-symbols-outlined {
        font-size: 18px;
      }

      /* Search & Filter Bar */
      .search-card {
        background: var(--tohfa-surface, #ffffff);
        border: 1px solid var(--tohfa-border, #e4e0d3);
        border-radius: 12px;
        padding: 10px 16px;
        display: flex;
        align-items: center;
        gap: 12px;
      }

      .search-box {
        display: flex;
        align-items: center;
        gap: 10px;
        flex: 1;
      }

      .search-box .material-symbols-outlined {
        color: var(--tohfa-slate, #7a8a80);
        font-size: 20px;
      }

      .search-input {
        border: none;
        outline: none;
        font-family: inherit;
        font-size: 14px;
        color: var(--tohfa-ink, #1d2420);
        width: 100%;
        background: transparent;
      }

      .filter-btn {
        background: transparent;
        border: none;
        cursor: pointer;
        color: var(--tohfa-slate, #5c6b63);
        display: flex;
        align-items: center;
        padding: 6px;
        border-radius: 6px;
      }

      .record-counter {
        font-size: 13.5px;
        font-weight: 700;
        color: var(--tohfa-ink, #1d2420);
        margin: 2px 2px -4px;
      }

      /* Data Table */
      .table-card {
        background: var(--tohfa-surface, #ffffff);
        border: 1px solid var(--tohfa-border, #e4e0d3);
        border-radius: 12px;
        overflow: hidden;
      }

      .data-table {
        width: 100%;
        border-collapse: collapse;
        text-align: left;
      }

      .data-table thead th {
        background: #fdf3dc;
        color: #7d6b53;
        font-size: 11px;
        font-weight: 700;
        letter-spacing: 0.5px;
        text-transform: uppercase;
        padding: 14px 18px;
        border-bottom: 1px solid var(--tohfa-border, #e4e0d3);
      }

      .data-table tbody td {
        padding: 16px 18px;
        border-bottom: 1px solid #f0ede3;
        vertical-align: middle;
        font-size: 13.5px;
        color: var(--tohfa-ink, #1d2420);
      }

      .data-table tbody tr:last-child td {
        border-bottom: none;
      }

      .data-table tbody tr:hover {
        background: #fdfbf7;
      }

      .cat-id {
        font-weight: 700;
        font-size: 13px;
        color: var(--tohfa-ink, #1d2420);
      }

      .cat-name-cell {
        display: flex;
        align-items: center;
        gap: 8px;
        font-weight: 700;
        color: var(--tohfa-ink, #1d2420);
      }

      .cat-avatar {
        width: 24px;
        height: 24px;
        border-radius: 50%;
        background: #f1ede3;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        font-size: 9px;
        color: var(--tohfa-slate, #7a8a80);
        font-weight: 700;
      }

      .cat-desc {
        color: var(--tohfa-slate, #5c6b63);
        font-size: 13px;
      }

      .linked-products-text {
        font-size: 13px;
        color: var(--tohfa-ink, #1d2420);
      }

      .grades-pills-row {
        display: flex;
        align-items: center;
        gap: 6px;
      }

      .grade-chip {
        padding: 2px 7px;
        border-radius: 6px;
        background: #fdf3dc;
        color: #b45309;
        font-size: 11px;
        font-weight: 700;
      }

      .status-pill-active {
        display: inline-flex;
        align-items: center;
        padding: 3px 12px;
        border-radius: 999px;
        background: #e6f5ed;
        color: #1e8e5a;
        font-size: 12px;
        font-weight: 600;
      }

      .updated-date {
        font-size: 12.5px;
        color: var(--tohfa-slate, #5c6b63);
        white-space: nowrap;
      }

      /* View Button (Only View per user instructions) */
      .btn-view-action {
        display: inline-flex;
        align-items: center;
        gap: 4px;
        background: #ffffff;
        border: 1px solid var(--tohfa-border, #e4e0d3);
        border-radius: 7px;
        padding: 6px 14px;
        font-family: inherit;
        font-size: 12px;
        font-weight: 700;
        color: var(--tohfa-amber, #e48932);
        cursor: pointer;
        transition: all 0.15s ease;
      }

      .btn-view-action:hover {
        background: #fdf3dc;
        border-color: #fae1b8;
      }

      .btn-view-action .material-symbols-outlined {
        font-size: 15px;
      }

      /* ==================================================== */
      /* DETAIL VIEW STYLES (Image 2)                         */
      /* ==================================================== */
      .detail-card {
        background: var(--tohfa-surface, #ffffff);
        border: 1px solid var(--tohfa-border, #e4e0d3);
        border-radius: 12px;
        overflow: hidden;
      }

      .detail-card-header {
        background: #fdf3dc;
        padding: 13px 20px;
        border-bottom: 1px solid var(--tohfa-border, #e4e0d3);
        font-size: 14.5px;
        font-weight: 700;
        color: #85531b;
      }

      .detail-card-body {
        padding: 6px 20px;
      }

      .detail-row {
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding: 12px 0;
        border-bottom: 1px solid #f2eee6;
        font-size: 13.5px;
      }

      .detail-row:last-child {
        border-bottom: none;
      }

      .detail-label {
        font-weight: 500;
        color: var(--tohfa-slate, #5c6b63);
      }

      .detail-val {
        font-weight: 700;
        color: var(--tohfa-ink, #1d2420);
        text-align: right;
      }

      .detail-val.muted {
        color: #8c9b92;
        font-weight: 500;
      }

      .crop-thumb-box {
        width: 32px;
        height: 32px;
        background: #f4f0e6;
        border: 1px dashed #d5cebf;
        border-radius: 6px;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        font-size: 9px;
        color: #8c9b92;
        text-align: center;
        line-height: 1.1;
      }
    `,
  ],
  template: `
    <div class="container">
      <!-- ============================================== -->
      <!-- VIEW 1: CATEGORIES & GRADES LIST (Image 1)     -->
      <!-- ============================================== -->
      <ng-container *ngIf="!selectedCategory()">
        <!-- Header -->
        <div class="page-header">
          <div class="header-title-group">
            <button
              type="button"
              class="back-btn"
              style="width: 36px; height: 36px; padding: 0; justify-content: center; border-radius: 9px;"
              (click)="back.emit()"
              aria-label="Back to Market & Pricing Dashboard"
            >
              <span class="material-symbols-outlined" aria-hidden="true">arrow_back</span>
            </button>
            <div class="category-icon-badge">
              <span class="material-symbols-outlined" aria-hidden="true">layers</span>
            </div>
            <div class="title-subtitle">
              <h1 class="page-title">Categories & Grades</h1>
              <p class="page-subtitle">Manage product categories and their grade classifications for market pricing.</p>
            </div>
          </div>
        </div>

        <!-- Search Bar -->
        <div class="search-card">
          <div class="search-box">
            <span class="material-symbols-outlined" aria-hidden="true">search</span>
            <input
              type="text"
              class="search-input"
              placeholder="Search category, product or crop"
              [ngModel]="searchQuery()"
              (ngModelChange)="searchQuery.set($event)"
            />
          </div>
          <button class="filter-btn">
            <span class="material-symbols-outlined" aria-hidden="true">tune</span>
          </button>
        </div>

        <div class="record-counter">{{ filteredCategories().length }} categories</div>

        <!-- Table -->
        <div class="table-card">
          <table class="data-table">
            <thead>
              <tr>
                <th>CATEGORY ID</th>
                <th>CATEGORY</th>
                <th>DESCRIPTION</th>
                <th>LINKED PRODUCTS</th>
                <th>AVAILABLE GRADES</th>
                <th>STATUS</th>
                <th>UPDATED</th>
                <th>ACTIONS</th>
              </tr>
            </thead>
            <tbody>
              <tr *ngFor="let cat of filteredCategories()">
                <td class="cat-id">{{ cat.id }}</td>
                <td>
                  <div class="cat-name-cell">
                    <span class="cat-avatar">pr</span>
                    <span>{{ cat.name }}</span>
                  </div>
                </td>
                <td class="cat-desc">{{ cat.description }}</td>
                <td class="linked-products-text">{{ cat.linkedProducts }}</td>
                <td>
                  <div class="grades-pills-row">
                    <span class="grade-chip" *ngFor="let g of cat.availableGrades">{{ g }}</span>
                  </div>
                </td>
                <td>
                  <span class="status-pill-active">{{ cat.status }}</span>
                </td>
                <td class="updated-date">{{ cat.updated }}</td>
                <td>
                  <!-- ONLY View button per user instruction -->
                  <button class="btn-view-action" (click)="openDetail(cat)">
                    <span class="material-symbols-outlined">visibility</span>
                    <span>View</span>
                  </button>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </ng-container>

      <!-- ============================================== -->
      <!-- VIEW 2: CATEGORY DETAIL (Image 2)              -->
      <!-- ============================================== -->
      <ng-container *ngIf="selectedCategory() as cat">
        <!-- Detail Header -->
        <div class="page-header">
          <div class="header-title-group">
            <button class="back-btn" style="padding: 9px 12px;" (click)="closeDetail()">
              <span class="material-symbols-outlined">arrow_back</span>
            </button>
            <div class="category-icon-badge">
              <span class="material-symbols-outlined">layers</span>
            </div>
            <div class="title-subtitle">
              <h1 class="page-title">{{ cat.name }}</h1>
              <p class="page-subtitle">Category details and associated products with grade configuration.</p>
            </div>
          </div>
        </div>

        <!-- Card 1: Category CAT-XXX details -->
        <div class="detail-card">
          <div class="detail-card-header">
            <span>Category {{ cat.id }}</span>
          </div>
          <div class="detail-card-body">
            <div class="detail-row">
              <span class="detail-label">Name</span>
              <span class="detail-val">{{ cat.name }}</span>
            </div>
            <div class="detail-row">
              <span class="detail-label">Description</span>
              <span class="detail-val">Demo category (proposed).</span>
            </div>
            <div class="detail-row">
              <span class="detail-label">Status</span>
              <span class="status-pill-active">{{ cat.status }}</span>
            </div>
            <div class="detail-row">
              <span class="detail-label">Associated products</span>
              <span class="detail-val">Tomato, Beans, Cabbage</span>
            </div>
            <div class="detail-row">
              <span class="detail-label">Grade configuration</span>
              <span class="detail-val muted">Not configured per category</span>
            </div>
            <div class="detail-row">
              <span class="detail-label">Created</span>
              <span class="detail-val">1 Mar 2026</span>
            </div>
            <div class="detail-row">
              <span class="detail-label">Updated</span>
              <span class="detail-val">1 Mar 2026, 09:00</span>
            </div>
          </div>
        </div>

        <!-- Card 2: Products in <Category> -->
        <div class="detail-card">
          <div class="detail-card-header">
            <span>Products in {{ cat.name }}</span>
          </div>

          <table class="data-table">
            <thead>
              <tr>
                <th>CROP / PRODUCT</th>
                <th>CROP CODE</th>
                <th>AVAILABLE GRADES</th>
                <th>STATUS</th>
                <th>UPDATED</th>
              </tr>
            </thead>
            <tbody>
              <tr *ngFor="let prod of cat.associatedProductsList">
                <td>
                  <div style="display: flex; align-items: center; gap: 10px;">
                    <span class="crop-thumb-box">photo</span>
                    <strong style="color: var(--tohfa-ink, #1d2420);">{{ prod.name }}</strong>
                  </div>
                </td>
                <td>{{ prod.code }}</td>
                <td>{{ prod.grades }}</td>
                <td>
                  <span class="status-pill-active">{{ prod.status }}</span>
                </td>
                <td class="updated-date">{{ prod.updated }}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </ng-container>
    </div>
  `,
})
export class CategoriesGradesComponent {
  @Output() back = new EventEmitter<void>();

  readonly categories = signal<CategoryItem[]>(INITIAL_CATEGORIES);
  readonly searchQuery = signal<string>('');
  readonly selectedCategory = signal<CategoryItem | null>(null);

  readonly filteredCategories = computed(() => {
    const q = this.searchQuery().trim().toLowerCase();
    const list = this.categories();
    if (!q) return list;
    return list.filter(
      (c) =>
        c.name.toLowerCase().includes(q) ||
        c.id.toLowerCase().includes(q) ||
        c.linkedProducts.toLowerCase().includes(q)
    );
  });

  openDetail(cat: CategoryItem): void {
    this.selectedCategory.set(cat);
  }

  closeDetail(): void {
    this.selectedCategory.set(null);
  }
}
