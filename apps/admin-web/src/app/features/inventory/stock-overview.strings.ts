/**
 * UI string catalogue for Inventory → Stock Overview. Per root CLAUDE.md §2.7 strings do not live
 * in components.
 */
const KG = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 0 });

export const STOCK_OVERVIEW_STRINGS = {
  BACK: 'Inventory & Warehouse',
  BACK_LABEL: 'Back to Inventory & Warehouse',
  TITLE: 'Stock Overview',
  SUBTITLE: 'Same product across all four warehouses.',
  LOAD_ERROR: 'Stock figures could not be loaded.',

  KPI_REGION: 'Stock summary',
  KPI_TOTAL_PRODUCTS: 'Total Products',
  KPI_WAREHOUSES: 'Warehouses',
  KPI_TOTAL_STOCK: 'Total Stock',
  KPI_LOW_STOCK: 'Low Stock Items',
  NOT_AVAILABLE: '—',
  count: (n: number): string => KG.format(n),
  /** `52,780 KG` — the design writes the unit in capitals. */
  kg: (value: string): string => `${value} KG`,

  FILTERS_REGION: 'Filter products',
  SEARCH_LABEL: 'Search product',
  SEARCH_PLACEHOLDER: 'Search product (e.g., Tomato, Potato...)',
  FILTER_WAREHOUSE: 'Filter by warehouse',
  ALL_WAREHOUSES: 'All Warehouses',
  FILTER_CATEGORY: 'Filter by category',
  ALL_CATEGORIES: 'All Categories',
  FILTER_STATUS: 'Filter by stock status',
  STOCK_STATUS: 'Stock Status',
  STATUS: {
    IN_STOCK: 'In Stock',
    LOW_STOCK: 'Low Stock',
    OUT_OF_STOCK: 'Out of Stock',
  } as const,
  APPLY: 'Apply Filters',
  RESET: 'Reset',

  COL_SNO: '#',
  COL_PRODUCT: 'Product',
  COL_UNIT: 'Unit',
  /** Header of a warehouse column, e.g. `Ooty / COO` (the table header renders it in capitals). */
  warehouseHeader: (name: string, code: string): string => `${name} / ${code}`,
  COL_TOTAL: 'Total Stock',
  COL_ACTIONS: 'Actions',
  UNIT: { KG: 'KG' } as const,
  PRODUCT_IMAGE: 'Product image',
  LOW_HINT: 'Below the reorder level at this warehouse',
  OUT_HINT: 'Out of stock at this warehouse',
  rowActions: (product: string): string => `Open the stock ledger for ${product}`,
  EMPTY: 'No products match these filters.',
  LOADING: 'Loading stock…',

  showing: (first: number, last: number, total: number): string =>
    total === 0 ? 'Showing 0 products' : `Showing ${first} – ${last} of ${total} products`,
  PREV_PAGE: 'Previous page',
  NEXT_PAGE: 'Next page',
} as const;
