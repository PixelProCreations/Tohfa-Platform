/**
 * MOCK DATA for Invoices & GST Billing (design 33.png). Served only through invoices.service.ts.
 *
 * The first ten rows are exactly the design's page 1; the other fourteen are generated so the KPI
 * tiles and pager read as drawn (24 invoices: 16 issued, 5 draft, 3 cancelled, ₹2,84,600 of
 * non-cancelled value). Every GST and total is derived from the taxable amount with `gstSplit`, so
 * the mock cannot drift from BR-98's arithmetic (the design's own numbers all agree with it).
 * Customer names, GSTINs and reasons are demo data, not UI copy.
 */
import {
  gstSplit,
  type CustomerType,
  type InvoiceChannel,
  type InvoiceEvent,
  type InvoiceRow,
  type InvoiceStatus,
} from './invoices.logic';

/**
 * `system_config` GST rate the design labels "GST (18%)". BR-98 reads it from
 * `system_config.retail_gst_rate_percent` (default 0); the real value arrives with the API.
 */
export const MOCK_GST_RATE_PERCENT = 18;

/** The seller's GST state code (Tamil Nadu); decides CGST + SGST versus IGST. */
export const MOCK_HOME_STATE_CODE = '33';

/** Year prefix of new invoice numbers (`INV-2026-…`). */
export const MOCK_INVOICE_YEAR = '2026';

interface Seed {
  no: string | null;
  so: string;
  name: string;
  gstin: string | null;
  channel: InvoiceChannel;
  date: string;
  /** Taxable amount in integer paise. */
  taxable: number;
  status: InvoiceStatus;
  reason?: string;
}

const TYPE_FOR_CHANNEL: Readonly<Record<InvoiceChannel, CustomerType>> = {
  B2B: 'B2B',
  HORECA: 'HORECA',
  ONLINE: 'RETAIL',
  MARKET_SALE: 'RETAIL',
  DIRECT_SALE: 'RETAIL',
};

const WAREHOUSES = ['Coonoor Warehouse', 'Ooty Warehouse', 'Kotagiri Warehouse'];

/** Design 33, page 1, in the drawn order. */
const DESIGN_ROWS: readonly Seed[] = [
  { no: 'INV-2026-0001', so: 'SO-0005', name: 'Demo Traders LLP', gstin: '33AABCD1234F1Z5', channel: 'B2B', date: '2026-10-05', taxable: 740_000, status: 'ISSUED' },
  { no: null, so: 'SO-0004', name: 'Demo Hotel Pvt Ltd', gstin: '33BCDHM5678L1Z3', channel: 'HORECA', date: '2026-10-05', taxable: 370_000, status: 'DRAFT' },
  { no: 'INV-2026-0003', so: 'SO-0009', name: 'Demo Customer D', gstin: null, channel: 'ONLINE', date: '2026-10-04', taxable: 14_000, status: 'CANCELLED', reason: 'Wrong billing details (demo)' },
  { no: 'INV-2026-0004', so: 'SO-0010', name: 'Green Leaf Restaurants', gstin: '29AAECC3456H1Z4', channel: 'HORECA', date: '2026-10-04', taxable: 2_840_000, status: 'ISSUED' },
  { no: 'INV-2026-0005', so: 'SO-0011', name: 'Kumar Farm Foods', gstin: '33KPFM0987N1Z7', channel: 'MARKET_SALE', date: '2026-10-03', taxable: 1_875_000, status: 'ISSUED' },
  { no: 'INV-2026-0006', so: 'SO-0012', name: 'Healthy Greens Stores', gstin: '33HGSN6543P1Z1', channel: 'DIRECT_SALE', date: '2026-10-03', taxable: 630_000, status: 'ISSUED' },
  { no: 'INV-2026-0007', so: 'SO-0013', name: 'Ooty Organic Mart', gstin: '33OOMT7890Q1Z6', channel: 'ONLINE', date: '2026-10-02', taxable: 495_000, status: 'ISSUED' },
  { no: 'INV-2026-0008', so: 'SO-0014', name: 'Blue Hills Cafeteria', gstin: '33BHCC0987R1Z9', channel: 'B2B', date: '2026-10-02', taxable: 3_200_000, status: 'ISSUED' },
  { no: 'INV-2026-0009', so: 'SO-0015', name: 'Coonoor Fresh & More', gstin: '33CFMM4321S1Z8', channel: 'DIRECT_SALE', date: '2026-10-01', taxable: 728_000, status: 'ISSUED' },
  { no: 'INV-2026-0010', so: 'SO-0016', name: 'Eco Foods Traders', gstin: '33EFTT5678T1Z3', channel: 'B2B', date: '2026-10-01', taxable: 2_540_000, status: 'ISSUED' },
];

/**
 * Pages 2–3. The taxable amounts are chosen so the non-cancelled totals add to exactly
 * ₹2,84,600.00; the last draft (₹20,156.44) absorbs the remainder in whole paise.
 */
const GENERATED_ROWS: readonly Seed[] = [
  { no: 'INV-2026-0011', so: 'SO-0017', name: 'Nilgiri Fresh Traders', gstin: '33NFTR2468U1Z2', channel: 'B2B', date: '2026-09-30', taxable: 980_000, status: 'ISSUED' },
  { no: 'INV-2026-0012', so: 'SO-0018', name: 'Hilltop Residency', gstin: '33HTRS1357V1Z4', channel: 'HORECA', date: '2026-09-29', taxable: 1_245_000, status: 'ISSUED' },
  { no: null, so: 'SO-0019', name: 'Demo Market Buyer 2', gstin: null, channel: 'MARKET_SALE', date: '2026-09-29', taxable: 275_000, status: 'DRAFT' },
  { no: 'INV-2026-0002', so: 'SO-0003', name: 'Demo Restaurant', gstin: '33DMRS8642W1Z6', channel: 'HORECA', date: '2026-09-28', taxable: 120_000, status: 'CANCELLED', reason: 'Duplicate invoice for the same order (demo)' },
  { no: 'INV-2026-0013', so: 'SO-0020', name: 'Green Leaf Stores', gstin: '33GLST9753X1Z8', channel: 'DIRECT_SALE', date: '2026-09-27', taxable: 620_000, status: 'ISSUED' },
  { no: 'INV-2026-0014', so: 'SO-0021', name: 'Valley Greens Online', gstin: null, channel: 'ONLINE', date: '2026-09-26', taxable: 1_560_000, status: 'ISSUED' },
  { no: null, so: 'SO-0022', name: 'Lakeview Hotel', gstin: '33LVHT3141Y1Z1', channel: 'HORECA', date: '2026-09-25', taxable: 540_000, status: 'DRAFT' },
  { no: 'INV-2026-0015', so: 'SO-0023', name: 'Kotagiri Kitchen', gstin: '33KTKN2718Z1Z5', channel: 'HORECA', date: '2026-09-24', taxable: 435_000, status: 'ISSUED' },
  { no: 'INV-2026-0016', so: 'SO-0024', name: 'Fresh Basket Retail', gstin: '33FBRT1618A1Z9', channel: 'MARKET_SALE', date: '2026-09-23', taxable: 1_100_000, status: 'ISSUED' },
  { no: 'INV-2026-0019', so: 'SO-0025', name: 'Demo Customer F', gstin: null, channel: 'ONLINE', date: '2026-09-22', taxable: 260_000, status: 'CANCELLED', reason: 'Order cancelled by customer before dispatch (demo)' },
  { no: 'INV-2026-0017', so: 'SO-0026', name: 'Mountain Mart', gstin: '33MTMT1414B1Z3', channel: 'B2B', date: '2026-09-22', taxable: 890_000, status: 'ISSUED' },
  { no: null, so: 'SO-0027', name: 'Demo Customer G', gstin: null, channel: 'DIRECT_SALE', date: '2026-09-21', taxable: 715_000, status: 'DRAFT' },
  { no: 'INV-2026-0018', so: 'SO-0028', name: 'Sunrise Caterers', gstin: '32SRCT1732C1Z7', channel: 'HORECA', date: '2026-09-21', taxable: 325_000, status: 'ISSUED' },
  { no: null, so: 'SO-0029', name: 'Blue Mountain Foods', gstin: '33BMFD2236D1Z2', channel: 'B2B', date: '2026-09-20', taxable: 2_015_644, status: 'DRAFT' },
];

function history(seed: Seed): InvoiceEvent[] {
  const events: InvoiceEvent[] = [{ kind: 'CREATED', at: `${seed.date}T09:30`, note: seed.so }];
  if (seed.status !== 'DRAFT') events.push({ kind: 'ISSUED', at: `${seed.date}T10:15`, note: seed.no });
  if (seed.status === 'CANCELLED') events.push({ kind: 'CANCELLED', at: `${seed.date}T16:40`, note: seed.reason ?? null });
  return events;
}

function toRow(seed: Seed, index: number): InvoiceRow {
  const { gstPaise, totalPaise } = gstSplit(seed.taxable, MOCK_GST_RATE_PERCENT);
  return {
    id: `inv-${String(index + 1).padStart(3, '0')}`,
    invoiceNumber: seed.no,
    salesOrder: seed.so,
    customerName: seed.name,
    gstin: seed.gstin,
    channel: seed.channel,
    customerType: TYPE_FOR_CHANNEL[seed.channel],
    invoiceDate: seed.date,
    taxablePaise: seed.taxable,
    gstPaise,
    totalPaise,
    status: seed.status,
    cancelReason: seed.reason ?? null,
    warehouse: WAREHOUSES[index % WAREHOUSES.length] ?? '',
    history: history(seed),
  };
}

export const MOCK_INVOICES: readonly InvoiceRow[] = [...DESIGN_ROWS, ...GENERATED_ROWS].map(toRow);
