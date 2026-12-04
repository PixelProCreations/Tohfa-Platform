/**
 * MOCK DATA for Returns, RMA & Refunds (design 35) and Return Detail (design 34). Served only
 * through returns.service.ts.
 *
 * The first ten rows are exactly the design's page 1, in the drawn order; the other fourteen are
 * generated so the tiles and pager read as drawn (24 returns: 4 pending review, 12 approved,
 * ₹8,450 refunded, 3 rejected, 5 processing). Names, products and descriptions are demo data.
 */
import { intakeTimeline, type ReturnChannel, type ReturnDetail, type ReturnRow, type ReturnStatus, type RowExtras } from './returns.logic';

export interface MockWarehouse {
  id: string;
  name: string;
}

export const MOCK_RETURN_WAREHOUSES: readonly MockWarehouse[] = [
  { id: 'wh-coonoor', name: 'Coonoor Warehouse' },
  { id: 'wh-ooty', name: 'Ooty Warehouse' },
  { id: 'wh-kotagiri', name: 'Kotagiri Warehouse' },
];

type Seed = [id: string, sale: string, customer: string, channel: ReturnChannel, product: string, kg: number, refundRupees: number, date: string, status: ReturnStatus, wh: string];

const SEEDS: readonly Seed[] = [
  // Design 35, page 1.
  ['RMA-0002', 'SO-0008', 'Demo Market Buyer 2', 'MARKET_SALE', 'Beans', 3, 450, '2026-11-18', 'PENDING_REVIEW', 'wh-coonoor'],
  ['RMA-0004', 'SO-0010', 'Demo Restaurant', 'HORECA', 'Carrot', 5, 250, '2026-11-17', 'APPROVED_REFUNDED', 'wh-ooty'],
  ['RMA-0003', 'SO-0009', 'Demo Customer D', 'ONLINE', 'Cabbage', 5, 0, '2026-11-16', 'REJECTED', 'wh-coonoor'],
  ['RMA-0005', 'SO-0012', 'Green Leaf Stores', 'DIRECT_SALE', 'Tomato', 4, 320, '2026-11-15', 'REFUNDED', 'wh-kotagiri'],
  ['RMA-0006', 'SO-0013', 'Nilgiri Fresh Traders', 'B2B', 'Potato', 10, 600, '2026-11-14', 'PROCESSING', 'wh-ooty'],
  ['RMA-0007', 'SO-0015', 'Blue Hills Cafeteria', 'HORECA', 'Onion', 8, 480, '2026-11-13', 'PENDING_REVIEW', 'wh-coonoor'],
  ['RMA-0008', 'SO-0016', 'Kumar Farm Foods', 'MARKET_SALE', 'Beetroot', 3, 180, '2026-11-12', 'APPROVED', 'wh-kotagiri'],
  ['RMA-0009', 'SO-0017', 'Ooty Organic Mart', 'ONLINE', 'Capsicum', 2, 0, '2026-11-11', 'REJECTED', 'wh-ooty'],
  ['RMA-0010', 'SO-0018', 'Coonoor Fresh & More', 'DIRECT_SALE', 'Cucumber', 6, 360, '2026-11-10', 'REFUNDED', 'wh-coonoor'],
  ['RMA-0011', 'SO-0019', 'Eco Foods Traders', 'B2B', 'Cauliflower', 5, 500, '2026-11-09', 'PROCESSING', 'wh-kotagiri'],
  // Pages 2–3 (generated). Refunded rows here add ₹7,520 to the ₹930 above = ₹8,450.
  ['RMA-0012', 'SO-0020', 'Hilltop Residency', 'HORECA', 'Tomato', 12, 1450, '2026-11-08', 'REFUNDED', 'wh-ooty'],
  ['RMA-0013', 'SO-0021', 'Valley Greens Online', 'ONLINE', 'Carrot', 6, 260, '2026-11-07', 'PENDING_REVIEW', 'wh-coonoor'],
  ['RMA-0014', 'SO-0022', 'Lakeview Hotel', 'HORECA', 'Beans', 8, 1200, '2026-11-06', 'APPROVED_REFUNDED', 'wh-kotagiri'],
  ['RMA-0015', 'SO-0023', 'Kotagiri Kitchen', 'HORECA', 'Potato', 7, 380, '2026-11-05', 'PROCESSING', 'wh-kotagiri'],
  ['RMA-0016', 'SO-0024', 'Fresh Basket Retail', 'MARKET_SALE', 'Cabbage', 14, 980, '2026-11-04', 'REFUNDED', 'wh-coonoor'],
  ['RMA-0017', 'SO-0025', 'Demo Customer F', 'ONLINE', 'Capsicum', 3, 540, '2026-11-03', 'PENDING_REVIEW', 'wh-ooty'],
  ['RMA-0018', 'SO-0026', 'Mountain Mart', 'B2B', 'Onion', 20, 1640, '2026-11-02', 'REFUNDED', 'wh-ooty'],
  ['RMA-0019', 'SO-0027', 'Demo Customer G', 'DIRECT_SALE', 'Cucumber', 4, 300, '2026-11-01', 'APPROVED', 'wh-coonoor'],
  ['RMA-0020', 'SO-0028', 'Sunrise Caterers', 'HORECA', 'Cauliflower', 6, 0, '2026-10-31', 'REJECTED', 'wh-kotagiri'],
  ['RMA-0021', 'SO-0029', 'Blue Mountain Foods', 'B2B', 'Beetroot', 10, 700, '2026-10-30', 'PROCESSING', 'wh-coonoor'],
  ['RMA-0022', 'SO-0030', 'Green Leaf Restaurants', 'HORECA', 'Tomato', 9, 1050, '2026-10-29', 'REFUNDED', 'wh-ooty'],
  ['RMA-0023', 'SO-0031', 'Healthy Greens Stores', 'DIRECT_SALE', 'Carrot', 7, 420, '2026-10-28', 'APPROVED', 'wh-kotagiri'],
  ['RMA-0024', 'SO-0032', 'Demo Traders LLP', 'B2B', 'Potato', 15, 1200, '2026-10-27', 'APPROVED_REFUNDED', 'wh-coonoor'],
  ['RMA-0025', 'SO-0033', 'Demo Customer H', 'ONLINE', 'Beans', 2, 220, '2026-10-26', 'PROCESSING', 'wh-ooty'],
];

export const MOCK_RETURNS: readonly ReturnRow[] = SEEDS.map(([id, saleId, customerName, channel, product, qtyKg, rupees, requestDate, status, warehouseId]) => ({
  id,
  saleId,
  customerName,
  channel,
  product,
  qtyKg,
  refundPaise: rupees * 100,
  requestDate,
  status,
  warehouseId,
}));

/** Unit price per product, paise per kg (demo values). */
const UNIT_PRICE: Readonly<Record<string, number>> = {
  Beans: 15_000,
  Carrot: 5_000,
  Cabbage: 4_000,
  Tomato: 10_000,
  Potato: 6_000,
  Onion: 6_000,
  Beetroot: 6_000,
  Capsicum: 12_000,
  Cucumber: 6_000,
  Cauliflower: 10_000,
};

/** The facts design 34 shows that a list row does not carry. */
export function mockExtras(row: ReturnRow): RowExtras {
  return {
    customerId: `CUS-${row.saleId.replace(/\D/g, '').padStart(6, '0')}`,
    maskedMobile: '+91 XXXXXX XXXXX',
    warehouseName: MOCK_RETURN_WAREHOUSES.find((w) => w.id === row.warehouseId)?.name ?? row.warehouseId,
    grade: 'Grade 1',
    unitPricePaise: UNIT_PRICE[row.product] ?? 0,
    purchasedKg: row.qtyKg * 2,
    description: `Customer reported damaged ${row.product.toLowerCase()} on delivery.`,
  };
}

/** Design 34 exactly; any unknown id opens this one. */
export const MOCK_DEFAULT_RETURN_DETAIL: ReturnDetail = {
  rmaId: 'RMA-2026-00125',
  status: 'PENDING_REVIEW',
  customerName: 'Ravi Kumar',
  customerId: 'CUS-001245',
  maskedMobile: '+91 XXXXXX XXXXX',
  orderId: 'ORD-002145',
  orderDate: '2026-09-24',
  warehouseName: 'Coonoor Warehouse',
  channel: 'ONLINE',
  paymentPaid: true,
  product: 'Tomato',
  grade: 'Grade 1',
  purchasedKg: 5,
  unitPricePaise: 10_000,
  lineTotalPaise: 50_000,
  issueCategory: 'DAMAGED',
  reportedDate: '2026-09-25',
  description: 'Customer reported damaged produce after pickup.',
  evidenceCount: 2,
  ticketId: 'TKT-2026-00125',
  returnQtyKg: 2,
  resolution: 'REFUND',
  timeline: intakeTimeline('2026-09-25'),
};
