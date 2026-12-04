/**
 * UI string catalogue for Inventory → crop detail. Per root CLAUDE.md §2.7 strings do not live in
 * components.
 */
import { INVENTORY_DASHBOARD_STRINGS as D } from './inventory-dashboard.strings';
import type { Period } from './crop-detail.logic';

const DATE_TIME = new Intl.DateTimeFormat('en-IN', {
  day: '2-digit',
  month: 'short',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hour12: true,
});

/** `StockTxnType` (docs/openapi.yaml) → the label the design's Movement Type pills use. */
const MOVEMENT_LABELS: Readonly<Record<string, string>> = {
  RECEIPT: 'Receiving',
  ADJUSTMENT: 'Stock Update',
  TRANSFER_IN: 'Transfer In',
  TRANSFER_OUT: 'Transfer Out',
  SALE: 'Sale',
  WASTAGE: 'Wastage',
  RETURN_IN: 'Return',
  RESERVATION: 'Reserved',
  RELEASE: 'Released',
};

export const CROP_DETAIL_STRINGS = {
  SUBTITLE: 'Crop details and warehouse stock information',
  LOADING: 'Loading crop…',
  CROP_IMAGE: 'Crop image',
  BACK: 'Back to Crop Records',
  EDIT_CROP: 'Edit Crop',
  EDIT_DETAILS: 'Edit Details',
  MORE_ACTIONS: 'More actions',
  MENU_LATEST_BATCH: 'View latest batch',
  MENU_STOCK_LEDGER: 'Open stock ledger',
  LOAD_ERROR: 'Some crop figures could not be loaded. Showing what is available.',
  NO_ACCESS: 'Your role cannot view inventory batches, so stock figures are not shown.',

  KPI_REGION: 'Crop summary',
  KPI_TOTAL_STOCK: 'Total Stock',
  KPI_CATEGORY: 'Category',
  KPI_GRADE: 'Grade',
  KPI_STATUS: 'Status',

  INFO_TITLE: 'Crop Information',
  INFO_NAME: 'Crop Name',
  INFO_ID: 'Crop ID',
  INFO_CATEGORY: 'Category',
  INFO_GRADE: 'Grade',
  INFO_UNIT: 'Unit',
  INFO_DESCRIPTION: 'Description',
  INFO_STATUS: 'Status',
  INFO_CREATED_BY: 'Created By',
  INFO_UPDATED: 'Last Updated',
  ALL_GRADES: 'All grades',
  /** Every `Quantity` in docs/openapi.yaml is kilograms. */
  UNIT_KG: 'kg',
  TAXONOMY_GAP: 'Crop ID, category, description and author come from the crop taxonomy, which your role cannot read.',

  OVERVIEW_TITLE: 'Stock Overview',
  OVERVIEW_TOTAL: 'Total Available Stock',
  BY_WAREHOUSE_TITLE: 'Stock by Warehouse',
  COL_WAREHOUSE: 'Warehouse',
  COL_AVAILABLE: 'Available Stock',
  NO_STOCK: 'No active stock of this crop in your warehouses.',

  HISTORY_TITLE: 'Stock Movement History',
  PERIOD_LABEL: 'Filter by period',
  PERIODS: [
    { value: 'ALL', label: 'All Time' },
    { value: '7D', label: 'Last 7 Days' },
    { value: '30D', label: 'Last 30 Days' },
    { value: '90D', label: 'Last 90 Days' },
  ] as readonly { value: Period; label: string }[],
  COL_DATE: 'Date & Time',
  COL_TYPE: 'Movement Type',
  COL_QTY: 'Quantity',
  COL_REFERENCE: 'Reference',
  COL_UPDATED_BY: 'Updated By',
  HISTORY_EMPTY: 'No stock movements in this period.',
  HISTORY_LOADING: 'Loading movements…',
  HISTORY_NO_ACCESS: 'Your role cannot read the stock ledger.',
  historyPartial: (n: number): string => `History covers the ${n} most recently received batches.`,
  showingRecords: (first: number, last: number, total: number): string =>
    total === 0 ? 'Showing 0 records' : `Showing ${first} – ${last} of ${total} records`,
  movement: (type: string): string => MOVEMENT_LABELS[type] ?? type,
  /** Prefixes for the Reference column, keyed by `StockLedgerEntry.refType`. */
  REF_PREFIXES: {
    stock_adjustment: 'ADJ',
    goods_receipt: 'RCV',
    warehouse_transfer: 'TRF',
    order_item: 'ORD',
  } as Readonly<Record<string, string>>,

  RELATED_TITLE: 'Related Information',
  RELATED_WAREHOUSE: 'Linked Warehouse',
  RELATED_CATEGORY: 'Crop Category',
  RELATED_STATUS: 'Inventory Status',

  ACTIVE: 'Active',
  INACTIVE: 'Inactive',
  dateTime: (iso: string): string => {
    const d = new Date(iso);
    return Number.isNaN(d.getTime()) ? iso : DATE_TIME.format(d);
  },

  // Shared with the dashboard so both screens say the same thing.
  kg: D.kg,
  grade: D.grade,
  date: D.date,
  STATUS: D.STATUS,
  NOT_AVAILABLE: D.NOT_AVAILABLE,
  PREV_PAGE: D.PREV_PAGE,
  NEXT_PAGE: D.NEXT_PAGE,
} as const;
