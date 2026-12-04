/**
 * MOCK DATA for the Inter-Warehouse Transfer screens — the only file that holds it.
 *
 * The values are copied from the designs: rows 1–10 of the list are 22.png exactly, the create form's
 * warehouses/product/stock are 23.png, and `MOCK_DEFAULT_DETAIL` is 24.png (TR-0002). Rows 11–48 are
 * generated deterministically so paging and filters have something to work on, with the status mix
 * chosen so the KPI tiles read 48 / 8 / 12 / 26 as drawn (two cancelled transfers make up the total).
 *
 * Reconnecting to the API replaces transfers.service.ts's use of this file; nothing else imports it
 * (apart from the unit test that pins it to the design).
 */
import type { TimelineEvent, TransferDetail, TransferRow, TransferStatus } from './transfers.logic';

export type MockWarehouse = {
  id: string;
  name: string;
  /** The radio-card label in 23.png. */
  shortName: string;
  /**
   * BR-102: both ends of a transfer must be active. "Nilgiris Warehouse" appears in the list design
   * (22.png) but is not one of BR-23's four warehouses (Ooty, Coonoor, Kotagiri, Gudalur), so it is
   * kept for history and filtering but cannot be picked on the create form.
   */
  active: boolean;
};

export const MOCK_WAREHOUSES: readonly MockWarehouse[] = [
  { id: 'wh-ooty', name: 'Ooty Warehouse', shortName: 'Ooty', active: true },
  { id: 'wh-coonoor', name: 'Coonoor Warehouse', shortName: 'Coonoor', active: true },
  { id: 'wh-kotagiri', name: 'Kotagiri Warehouse', shortName: 'Kotagiri', active: true },
  { id: 'wh-gudalur', name: 'Gudalur Market', shortName: 'Gudalur Market', active: true },
  { id: 'wh-nilgiris', name: 'Nilgiris Warehouse', shortName: 'Nilgiris', active: false },
];

export type MockProduct = {
  id: string;
  name: string;
  grade: string;
  /** The select option in 23.png ("Tomato — Grade 1"). */
  label: string;
  /** The Review Summary value in 23.png ("Tomato G1"). */
  shortLabel: string;
};

export const MOCK_PRODUCTS: readonly MockProduct[] = [
  { id: 'tomato-g1', name: 'Tomato', grade: 'Grade 1', label: 'Tomato — Grade 1', shortLabel: 'Tomato G1' },
  { id: 'potato-g1', name: 'Potatoes', grade: 'Grade 1', label: 'Potatoes — Grade 1', shortLabel: 'Potatoes G1' },
  { id: 'carrot-g1', name: 'Carrots', grade: 'Grade 1', label: 'Carrots — Grade 1', shortLabel: 'Carrots G1' },
  { id: 'beans-g1', name: 'Beans', grade: 'Grade 1', label: 'Beans — Grade 1', shortLabel: 'Beans G1' },
  { id: 'cabbage-g2', name: 'Cabbage', grade: 'Grade 2', label: 'Cabbage — Grade 2', shortLabel: 'Cabbage G2' },
  { id: 'apple-g1', name: 'Apples', grade: 'Grade 1', label: 'Apples — Grade 1', shortLabel: 'Apples G1' },
  { id: 'greens-g1', name: 'Greens', grade: 'Grade 1', label: 'Greens — Grade 1', shortLabel: 'Greens G1' },
];

/**
 * Free shelf stock per warehouse and product (`Quantity` kg strings; BR-100's free shelf in reality).
 * Missing entries mean nothing is available. Ooty's tomatoes are 23.png's "120 KG".
 */
export const MOCK_STOCK: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  'wh-ooty': { 'tomato-g1': '120', 'potato-g1': '640', 'carrot-g1': '310.5', 'beans-g1': '85', 'cabbage-g2': '220', 'greens-g1': '48' },
  'wh-coonoor': { 'tomato-g1': '75', 'potato-g1': '410', 'carrot-g1': '260', 'beans-g1': '140', 'apple-g1': '90' },
  'wh-kotagiri': { 'tomato-g1': '60', 'cabbage-g2': '380', 'apple-g1': '520', 'greens-g1': '130' },
  'wh-gudalur': { 'tomato-g1': '200', 'potato-g1': '150', 'beans-g1': '95', 'greens-g1': '70' },
};

/**
 * The list's default created-date range, as drawn in 22.png ("Oct 1 – Oct 31, 2026"), which is the
 * month the mock rows fall in. Against live data this would be the current month.
 */
export const MOCK_DEFAULT_RANGE = { dateFrom: '2026-10-01', dateTo: '2026-10-31' } as const;

/** Mock only: expected arrival of a newly created transfer (the API has no expected-arrival field). */
export const MOCK_TRANSIT_DAYS = 2;

/** The actor shown on generated timeline events (24.png). */
export const MOCK_ACTOR = 'Demo Main Warehouse Admin';
export const MOCK_TRANSPORT = 'Demo vehicle (placeholder)';
export const MOCK_REASON = 'Demo transfer reason (placeholder).';

function name(id: string): string {
  return MOCK_WAREHOUSES.find((w) => w.id === id)?.name ?? id;
}

function row(
  transferNumber: string,
  from: string,
  to: string,
  items: string,
  qtyKg: string,
  createdAt: string,
  expectedArrival: string,
  status: TransferStatus,
): TransferRow {
  return {
    id: transferNumber,
    transferNumber,
    fromWarehouseId: from,
    fromWarehouseName: name(from),
    toWarehouseId: to,
    toWarehouseName: name(to),
    items,
    qtyKg,
    createdAt,
    expectedArrival,
    status,
  };
}

/** 22.png, rows 1–10, exactly. */
const DESIGN_ROWS: readonly TransferRow[] = [
  row('TRF-00284', 'wh-coonoor', 'wh-ooty', 'Potatoes, Carrots', '200', '2026-10-12T10:24:00+05:30', '2026-10-14', 'IN_TRANSIT'),
  row('TRF-00285', 'wh-ooty', 'wh-kotagiri', 'Cabbage, Beans', '350', '2026-10-11T16:15:00+05:30', '2026-10-13', 'ARRIVED'),
  row('TRF-00286', 'wh-kotagiri', 'wh-nilgiris', 'Apples', '500', '2026-10-10T11:30:00+05:30', '2026-10-12', 'RECEIVED'),
  row('TRF-00287', 'wh-nilgiris', 'wh-coonoor', 'Carrots, Greens', '300', '2026-10-10T09:05:00+05:30', '2026-10-12', 'CREATED'),
  row('TRF-00288', 'wh-coonoor', 'wh-kotagiri', 'Potatoes, Cabbage', '450', '2026-10-09T14:40:00+05:30', '2026-10-11', 'RECEIVED'),
  row('TRF-00289', 'wh-ooty', 'wh-coonoor', 'Beans, Carrots', '250', '2026-10-08T11:00:00+05:30', '2026-10-10', 'IN_TRANSIT'),
  row('TRF-00290', 'wh-kotagiri', 'wh-ooty', 'Apples, Greens', '600', '2026-10-07T15:25:00+05:30', '2026-10-09', 'ARRIVED'),
  row('TRF-00291', 'wh-nilgiris', 'wh-coonoor', 'Cabbage, Potatoes', '400', '2026-10-06T10:10:00+05:30', '2026-10-08', 'RECEIVED'),
  row('TRF-00292', 'wh-coonoor', 'wh-nilgiris', 'Carrots, Beans, Greens', '550', '2026-10-05T13:15:00+05:30', '2026-10-07', 'ARRIVED'),
  row('TRF-00293', 'wh-ooty', 'wh-kotagiri', 'Potatoes, Apples', '200', '2026-10-04T09:20:00+05:30', '2026-10-06', 'CREATED'),
];

/** Statuses of generated rows 11–48: 6 created, 10 in transit, 10 arrived, 10 received, 2 cancelled. */
const GENERATED_STATUSES: readonly TransferStatus[] = [
  'IN_TRANSIT', 'ARRIVED', 'RECEIVED', 'CREATED', 'IN_TRANSIT', 'RECEIVED', 'ARRIVED', 'CANCELLED', 'IN_TRANSIT', 'RECEIVED',
  'ARRIVED', 'CREATED', 'IN_TRANSIT', 'RECEIVED', 'ARRIVED', 'IN_TRANSIT', 'RECEIVED', 'CREATED', 'ARRIVED', 'IN_TRANSIT',
  'RECEIVED', 'ARRIVED', 'CREATED', 'IN_TRANSIT', 'RECEIVED', 'ARRIVED', 'IN_TRANSIT', 'CANCELLED', 'RECEIVED', 'ARRIVED',
  'CREATED', 'IN_TRANSIT', 'RECEIVED', 'ARRIVED', 'CREATED', 'RECEIVED', 'ARRIVED', 'IN_TRANSIT',
];
const GENERATED_ITEMS = [
  'Potatoes, Carrots', 'Cabbage, Beans', 'Apples', 'Carrots, Greens', 'Potatoes, Cabbage', 'Beans, Carrots',
  'Apples, Greens', 'Cabbage, Potatoes', 'Tomato', 'Beans', 'Greens, Carrots',
];
const GENERATED_QTY = ['150', '200', '250', '300', '350', '400', '450', '500', '550', '600'];
const ALL_WAREHOUSE_IDS = MOCK_WAREHOUSES.map((w) => w.id);

/** Rows 11–48: older than TRF-00293, every one still inside Oct 1 – Oct 31, 2026. */
function generatedRows(): TransferRow[] {
  const rows: TransferRow[] = [];
  // Wall-clock IST minutes, held in a UTC Date so no timezone conversion happens.
  let clock = Date.UTC(2026, 9, 4, 8, 0);
  GENERATED_STATUSES.forEach((status, i) => {
    clock -= (100 + (i % 3) * 15) * 60_000;
    const stamp = new Date(clock).toISOString().slice(0, 19);
    const arrival = new Date(clock);
    arrival.setUTCDate(arrival.getUTCDate() + MOCK_TRANSIT_DAYS);
    const from = ALL_WAREHOUSE_IDS[i % ALL_WAREHOUSE_IDS.length] ?? 'wh-ooty';
    const to = ALL_WAREHOUSE_IDS[(i + 1 + (i % 4)) % ALL_WAREHOUSE_IDS.length] ?? 'wh-coonoor';
    rows.push(
      row(
        `TRF-${String(294 + i).padStart(5, '0')}`,
        from,
        to,
        GENERATED_ITEMS[i % GENERATED_ITEMS.length] ?? 'Potatoes',
        GENERATED_QTY[(i * 3) % GENERATED_QTY.length] ?? '200',
        `${stamp}+05:30`,
        arrival.toISOString().slice(0, 10),
        status,
      ),
    );
  });
  return rows;
}

/** All 48 transfers, newest first, as the list endpoint would return them. */
export const MOCK_TRANSFERS: readonly TransferRow[] = [...DESIGN_ROWS, ...generatedRows()];

/** 24.png: the detail shown for any id the mock list does not know. */
export const MOCK_DEFAULT_DETAIL: TransferDetail = {
  id: 'TR-0002',
  transferNumber: 'TR-0002',
  status: 'IN_TRANSIT',
  fromLabel: 'Main Warehouse, Ooty',
  toLabel: 'Sub Warehouse, Kotagiri',
  productName: 'Beans',
  grade: 'Grade 1',
  batchCode: 'BT-0002',
  requestedKg: '50',
  dispatchedKg: '50',
  dispatchReference: 'DSP-TR-0002',
  transport: MOCK_TRANSPORT,
  receivedKg: '0',
  damagedKg: '0',
  missingKg: '0',
  excessKg: '0',
  reason: MOCK_REASON,
  timeline: [
    { kind: 'IN_TRANSIT', at: '2026-10-12T12:00:00+05:30', actorName: MOCK_ACTOR, emphasis: true },
    { kind: 'DISPATCHED', at: '2026-10-12T12:00:00+05:30', actorName: MOCK_ACTOR, qtyKg: '50', emphasis: true },
    { kind: 'SUBMITTED', at: '2026-10-12T09:10:00+05:30', actorName: MOCK_ACTOR, emphasis: false },
    { kind: 'CREATED', at: '2026-10-12T09:00:00+05:30', actorName: MOCK_ACTOR, emphasis: false },
  ],
};

/** Details the list row does not carry (product, grade, reason) for transfers created in this session. */
export type MockExtra = { productName: string; grade: string; reason: string };

function shift(stamp: string, minutes: number): string {
  const d = new Date(`${stamp.slice(0, 19)}Z`);
  d.setUTCMinutes(d.getUTCMinutes() + minutes);
  return `${d.toISOString().slice(0, 19)}+05:30`;
}

/**
 * The detail of a list row, derived the way the mock imagines its life: submitted ten minutes after
 * creation, dispatched three hours later, arrived on the expected date, received an hour and a half
 * after arriving.
 */
export function mockDetailFromRow(r: TransferRow, extra: MockExtra | undefined): TransferDetail {
  const dispatched = r.status === 'IN_TRANSIT' || r.status === 'ARRIVED' || r.status === 'RECEIVED';
  const arrived = r.status === 'ARRIVED' || r.status === 'RECEIVED';
  const created: TimelineEvent = { kind: 'CREATED', at: r.createdAt, actorName: MOCK_ACTOR, emphasis: false };
  const events: TimelineEvent[] = [created, { kind: 'SUBMITTED', at: shift(r.createdAt, 10), actorName: MOCK_ACTOR, emphasis: false }];
  if (dispatched) {
    const at = shift(r.createdAt, 190);
    events.push({ kind: 'DISPATCHED', at, actorName: MOCK_ACTOR, qtyKg: r.qtyKg, emphasis: true });
    events.push({ kind: 'IN_TRANSIT', at, actorName: MOCK_ACTOR, emphasis: true });
  }
  if (arrived) events.push({ kind: 'ARRIVED', at: `${r.expectedArrival}T10:00:00+05:30`, actorName: MOCK_ACTOR, emphasis: true });
  if (r.status === 'RECEIVED') {
    events.push({ kind: 'RECEIVED', at: `${r.expectedArrival}T11:30:00+05:30`, actorName: MOCK_ACTOR, qtyKg: r.qtyKg, emphasis: true });
  }
  if (r.status === 'CANCELLED') events.push({ kind: 'CANCELLED', at: shift(r.createdAt, 60), actorName: MOCK_ACTOR, emphasis: true });
  const digits = r.transferNumber.replace(/\D/g, '');
  return {
    id: r.id,
    transferNumber: r.transferNumber,
    status: r.status,
    fromLabel: r.fromWarehouseName,
    toLabel: r.toWarehouseName,
    productName: extra?.productName ?? r.items,
    grade: extra?.grade ?? 'Grade 1',
    batchCode: `BT-${digits}`,
    requestedKg: r.qtyKg,
    dispatchedKg: dispatched ? r.qtyKg : '0',
    dispatchReference: dispatched ? `DSP-${r.transferNumber}` : null,
    transport: dispatched ? MOCK_TRANSPORT : null,
    receivedKg: arrived ? r.qtyKg : '0',
    damagedKg: '0',
    missingKg: '0',
    excessKg: '0',
    reason: extra?.reason ?? MOCK_REASON,
    timeline: events.reverse(),
  };
}
