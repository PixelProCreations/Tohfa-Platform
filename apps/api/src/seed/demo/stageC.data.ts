/**
 * Stage C fixtures: the customer side. Six customers (five retail households and one hotel
 * kitchen) in the Nilgiris and the Coimbatore plains, their delivery addresses, the cash they
 * hand over at a warehouse counter, and what they order from the stage-B catalog.
 *
 * Money and quantities are wire-format strings (Money: rupees with two decimals backed by integer
 * paise; quantities: 3-decimal kg), exactly what the services validate. No threshold lives here:
 * the cash top-up cap, cart lock window, delivery fee and slot cut-off are read from system_config
 * by the services (and the cap is re-checked by stageC.ts before anything is written).
 *
 * Everything is fake: names, mobiles in the demo range +9198711001xx, `@tohfa.demo` emails,
 * `DEMO-FCT-` fiscal cash tags and `TN43 DM` vehicle numbers.
 */
import type { ProduceGrade } from './stageB.data.js';

export type WarehouseCode = 'WH-OOTY' | 'WH-KOTA';

export interface DemoAddressSpec {
  label: 'HOME' | 'OFFICE' | 'OTHER';
  line1: string;
  line2: string | null;
  city: string;
  district: string;
  pincode: string;
  lat: number;
  lng: number;
  landmark: string | null;
  isDefault: boolean;
}

export interface DemoTopupSpec {
  /** Stable per top-up; the Idempotency-Key and the fiscal cash tag both derive from it. */
  key: string;
  warehouseCode: WarehouseCode;
  amount: string;
  fiscalCashTag: string;
}

export interface DemoCustomerSpec {
  key: string;
  fullName: string;
  email: string;
  mobile: string;
  customerType: 'RETAIL' | 'HORECA';
  businessName?: string;
  businessType?: string;
  preferredWarehouseCode: WarehouseCode;
  addresses: readonly DemoAddressSpec[];
  topups: readonly DemoTopupSpec[];
}

export const STAGE_C_CUSTOMERS: readonly DemoCustomerSpec[] = [
  {
    key: 'customer-ooty',
    fullName: 'Priya Raghavan',
    email: 'nilgiris.customer1@tohfa.demo',
    mobile: '+919871100101',
    customerType: 'RETAIL',
    preferredWarehouseCode: 'WH-OOTY',
    addresses: [
      {
        label: 'HOME',
        line1: '14 Fernhill Palace Road',
        line2: 'Near St. Thomas Church',
        city: 'Ooty',
        district: 'The Nilgiris',
        pincode: '643004',
        lat: 11.3982,
        lng: 76.6935,
        landmark: 'Fernhill bus stop',
        isDefault: true,
      },
      {
        label: 'OFFICE',
        line1: '2nd Floor, Commercial Road',
        line2: 'Charring Cross',
        city: 'Ooty',
        district: 'The Nilgiris',
        pincode: '643001',
        lat: 11.4118,
        lng: 76.7036,
        landmark: null,
        isDefault: false,
      },
    ],
    topups: [{ key: 'ooty-1', warehouseCode: 'WH-OOTY', amount: '5000.00', fiscalCashTag: 'DEMO-FCT-OOTY-0001' }],
  },
  {
    key: 'customer-coonoor',
    fullName: 'Arun Kumar Subramaniam',
    email: 'nilgiris.customer2@tohfa.demo',
    mobile: '+919871100102',
    customerType: 'RETAIL',
    preferredWarehouseCode: 'WH-OOTY',
    addresses: [
      {
        label: 'HOME',
        line1: '7 Bedford Circle',
        line2: 'Upper Coonoor',
        city: 'Coonoor',
        district: 'The Nilgiris',
        pincode: '643101',
        lat: 11.3530,
        lng: 76.8020,
        landmark: 'Opposite Bedford post office',
        isDefault: true,
      },
    ],
    topups: [{ key: 'coonoor-1', warehouseCode: 'WH-OOTY', amount: '3000.00', fiscalCashTag: 'DEMO-FCT-OOTY-0002' }],
  },
  {
    key: 'customer-kotagiri',
    fullName: 'Fathima Begum',
    email: 'nilgiris.customer3@tohfa.demo',
    mobile: '+919871100103',
    customerType: 'RETAIL',
    preferredWarehouseCode: 'WH-KOTA',
    addresses: [
      {
        label: 'HOME',
        line1: '22 Johnstone Square',
        line2: null,
        city: 'Kotagiri',
        district: 'The Nilgiris',
        pincode: '643217',
        lat: 11.4211,
        lng: 76.8622,
        landmark: 'Behind the Kotagiri market',
        isDefault: true,
      },
    ],
    topups: [{ key: 'kotagiri-1', warehouseCode: 'WH-KOTA', amount: '4000.00', fiscalCashTag: 'DEMO-FCT-KOTA-0001' }],
  },
  {
    key: 'customer-coimbatore',
    fullName: 'Senthil Nathan',
    email: 'nilgiris.customer4@tohfa.demo',
    mobile: '+919871100104',
    customerType: 'RETAIL',
    preferredWarehouseCode: 'WH-OOTY',
    addresses: [
      {
        label: 'HOME',
        line1: '41 Diwan Bahadur Road',
        line2: 'R.S. Puram',
        city: 'Coimbatore',
        district: 'Coimbatore',
        pincode: '641002',
        lat: 11.0090,
        lng: 76.9497,
        landmark: null,
        isDefault: true,
      },
      {
        label: 'OTHER',
        line1: 'Weekend cottage, Lovedale Road',
        line2: null,
        city: 'Ooty',
        district: 'The Nilgiris',
        pincode: '643003',
        lat: 11.3862,
        lng: 76.7210,
        landmark: 'Near Lawrence School gate',
        isDefault: false,
      },
    ],
    topups: [
      { key: 'coimbatore-1', warehouseCode: 'WH-OOTY', amount: '5000.00', fiscalCashTag: 'DEMO-FCT-OOTY-0003' },
      { key: 'coimbatore-2', warehouseCode: 'WH-OOTY', amount: '2000.00', fiscalCashTag: 'DEMO-FCT-OOTY-0004' },
    ],
  },
  {
    key: 'customer-mettupalayam',
    fullName: 'Lakshmi Narayanan',
    email: 'nilgiris.customer5@tohfa.demo',
    mobile: '+919871100105',
    customerType: 'RETAIL',
    preferredWarehouseCode: 'WH-KOTA',
    addresses: [
      {
        label: 'HOME',
        line1: '9 Ooty Main Road',
        line2: 'Annur Junction',
        city: 'Mettupalayam',
        district: 'Coimbatore',
        pincode: '641301',
        lat: 11.2990,
        lng: 76.9370,
        landmark: null,
        isDefault: true,
      },
    ],
    topups: [{ key: 'mettupalayam-1', warehouseCode: 'WH-KOTA', amount: '2500.00', fiscalCashTag: 'DEMO-FCT-KOTA-0002' }],
  },
  {
    key: 'customer-hillcrest',
    fullName: 'Rajesh Menon',
    email: 'nilgiris.customer6@tohfa.demo',
    mobile: '+919871100106',
    customerType: 'HORECA',
    businessName: 'Hillcrest Kitchen (DEMO)',
    businessType: 'Restaurant',
    preferredWarehouseCode: 'WH-OOTY',
    addresses: [
      {
        label: 'OFFICE',
        line1: 'Hillcrest Kitchen, 3 Club Road',
        line2: 'Near the Botanical Garden',
        city: 'Ooty',
        district: 'The Nilgiris',
        pincode: '643002',
        lat: 11.4183,
        lng: 76.7114,
        landmark: 'Service entrance at the back',
        isDefault: true,
      },
    ],
    // Exactly the configured cap (BR-19b: the cap itself is accepted).
    topups: [{ key: 'hillcrest-1', warehouseCode: 'WH-OOTY', amount: '10000.00', fiscalCashTag: 'DEMO-FCT-OOTY-0005' }],
  },
];

/** Delivery partners the warehouse admins register (delivery.partner.manage). */
export const STAGE_C_DELIVERY_PARTNERS = [
  { key: 'ooty-rider', name: 'Demo Rider Ravi (Ooty)', phone: '+919871100151', vehicleRef: 'TN43 DM 0151', warehouseCode: 'WH-OOTY' },
  { key: 'kotagiri-rider', name: 'Demo Rider Mani (Kotagiri)', phone: '+919871100152', vehicleRef: 'TN43 DM 0152', warehouseCode: 'WH-KOTA' },
] as const satisfies ReadonlyArray<{ key: string; name: string; phone: string; vehicleRef: string; warehouseCode: WarehouseCode }>;

export interface DemoOrderLine {
  cropSlug: string;
  grade: ProduceGrade;
  qtyKg: string;
}

/**
 * Where an order is left. Statuses are reached only through the real services:
 * CONFIRMED (checkout) -> PACKED (pack) -> READY_FOR_PICKUP | OUT_FOR_DELIVERY (dispatch)
 * -> PICKED_UP | DELIVERED (handover OTP); CANCELLED by the customer from CONFIRMED.
 */
export type DemoOrderTarget =
  | 'CONFIRMED'
  | 'PACKED'
  | 'READY_FOR_PICKUP'
  | 'OUT_FOR_DELIVERY'
  | 'DELIVERED'
  | 'PICKED_UP'
  | 'CANCELLED';

export interface DemoReturnSpec {
  /** REFUNDED walks PENDING -> INSPECTED -> APPROVED -> REFUNDED (BR-61); PENDING is left as filed. */
  outcome: 'REFUNDED' | 'PENDING';
  cropSlug: string;
  grade: ProduceGrade;
  qtyKg: string;
  reason: string;
  note: string;
  inspection?: { condition: 'GOOD' | 'DAMAGED' | 'SPOILED'; acceptedQty: string; damagedQty: string; notes: string };
}

export interface DemoOrderSpec {
  key: string;
  customerKey: string;
  warehouseCode: WarehouseCode;
  fulfilment: 'PICKUP' | 'DELIVERY';
  /** DELIVERY only: the label of one of the customer's addresses. */
  addressLabel?: DemoAddressSpec['label'];
  slot?: 'MORNING_8_12' | 'AFTERNOON_12_4' | 'EVENING_4_8';
  lines: readonly DemoOrderLine[];
  target: DemoOrderTarget;
  cancelReason?: string;
  return?: DemoReturnSpec;
}

export const STAGE_C_ORDERS: readonly DemoOrderSpec[] = [
  {
    key: 'ooty-veg-delivery',
    customerKey: 'customer-ooty',
    warehouseCode: 'WH-OOTY',
    fulfilment: 'DELIVERY',
    addressLabel: 'HOME',
    slot: 'MORNING_8_12',
    lines: [
      { cropSlug: 'cauliflower', grade: 'GRADE_1', qtyKg: '2.000' },
      { cropSlug: 'beetroot', grade: 'GRADE_1', qtyKg: '2.000' },
    ],
    target: 'DELIVERED',
    return: {
      outcome: 'REFUNDED',
      cropSlug: 'beetroot',
      grade: 'GRADE_1',
      qtyKg: '1.000',
      // Inspected GOOD, so the refund also puts the 1 kg back on the batch (BR-249).
      reason: 'Ordered more than needed',
      note: 'We ordered twice the beetroot we needed this week; the extra bag is unopened.',
      inspection: { condition: 'GOOD', acceptedQty: '1.000', damagedQty: '0.000', notes: 'Bag unopened and firm; the full 1 kg is accepted back into stock and refunded.' },
    },
  },
  {
    key: 'ooty-tea-pickup',
    customerKey: 'customer-ooty',
    warehouseCode: 'WH-OOTY',
    fulfilment: 'PICKUP',
    lines: [{ cropSlug: 'tea', grade: 'GRADE_1', qtyKg: '0.500' }],
    target: 'CONFIRMED',
  },
  {
    key: 'coonoor-fruit-delivery',
    customerKey: 'customer-coonoor',
    warehouseCode: 'WH-OOTY',
    fulfilment: 'DELIVERY',
    addressLabel: 'HOME',
    slot: 'EVENING_4_8',
    lines: [
      { cropSlug: 'avocado', grade: 'GRADE_2', qtyKg: '1.500' },
      { cropSlug: 'banana', grade: 'GRADE_2', qtyKg: '3.000' },
    ],
    target: 'OUT_FOR_DELIVERY',
  },
  {
    key: 'coonoor-coffee-pickup',
    customerKey: 'customer-coonoor',
    warehouseCode: 'WH-OOTY',
    fulfilment: 'PICKUP',
    lines: [{ cropSlug: 'coffee', grade: 'GRADE_1', qtyKg: '1.000' }],
    target: 'PICKED_UP',
    return: {
      outcome: 'PENDING',
      cropSlug: 'coffee',
      grade: 'GRADE_1',
      qtyKg: '0.250',
      reason: 'Wrong item',
      note: 'One pouch was ground coffee; I had asked for beans.',
    },
  },
  {
    key: 'kotagiri-veg-pickup',
    customerKey: 'customer-kotagiri',
    warehouseCode: 'WH-KOTA',
    fulfilment: 'PICKUP',
    lines: [
      { cropSlug: 'carrot', grade: 'GRADE_1', qtyKg: '3.000' },
      { cropSlug: 'potato', grade: 'GRADE_1', qtyKg: '5.000' },
      { cropSlug: 'cabbage', grade: 'GRADE_1', qtyKg: '2.000' },
    ],
    target: 'READY_FOR_PICKUP',
  },
  {
    key: 'kotagiri-beans-delivery',
    customerKey: 'customer-kotagiri',
    warehouseCode: 'WH-KOTA',
    fulfilment: 'DELIVERY',
    addressLabel: 'HOME',
    slot: 'AFTERNOON_12_4',
    lines: [
      { cropSlug: 'beans', grade: 'GRADE_1', qtyKg: '2.000' },
      { cropSlug: 'carrot', grade: 'GRADE_2', qtyKg: '2.000' },
    ],
    target: 'DELIVERED',
  },
  {
    key: 'coimbatore-spice-pickup',
    customerKey: 'customer-coimbatore',
    warehouseCode: 'WH-OOTY',
    fulfilment: 'PICKUP',
    lines: [
      { cropSlug: 'pepper', grade: 'GRADE_1', qtyKg: '1.000' },
      { cropSlug: 'tea', grade: 'GRADE_1', qtyKg: '1.000' },
    ],
    target: 'PICKED_UP',
  },
  {
    key: 'coimbatore-avocado-cancelled',
    customerKey: 'customer-coimbatore',
    warehouseCode: 'WH-OOTY',
    fulfilment: 'PICKUP',
    lines: [{ cropSlug: 'avocado', grade: 'GRADE_1', qtyKg: '2.000' }],
    target: 'CANCELLED',
    cancelReason: 'Plans changed; not travelling up to Ooty this weekend.',
  },
  {
    key: 'hillcrest-kitchen-weekly',
    customerKey: 'customer-hillcrest',
    warehouseCode: 'WH-OOTY',
    fulfilment: 'DELIVERY',
    addressLabel: 'OFFICE',
    slot: 'MORNING_8_12',
    lines: [
      { cropSlug: 'cauliflower', grade: 'GRADE_1', qtyKg: '10.000' },
      { cropSlug: 'beetroot', grade: 'GRADE_1', qtyKg: '8.000' },
      { cropSlug: 'avocado', grade: 'GRADE_1', qtyKg: '5.000' },
    ],
    target: 'PACKED',
  },
  {
    key: 'hillcrest-kitchen-fruit',
    customerKey: 'customer-hillcrest',
    warehouseCode: 'WH-OOTY',
    fulfilment: 'DELIVERY',
    addressLabel: 'OFFICE',
    slot: 'AFTERNOON_12_4',
    lines: [
      { cropSlug: 'banana', grade: 'GRADE_2', qtyKg: '6.000' },
      { cropSlug: 'avocado', grade: 'GRADE_2', qtyKg: '4.000' },
    ],
    target: 'DELIVERED',
    // Inspected DAMAGED: refunded to the wallet but NOT restocked (BR-249 owner decision: damaged
    // goods are not sold again), so the demo shows both return outcomes.
    return: {
      outcome: 'REFUNDED',
      cropSlug: 'banana',
      grade: 'GRADE_2',
      qtyKg: '2.000',
      reason: 'Damaged on arrival',
      note: 'Two hands of banana were crushed and bruised black when the crate was opened.',
      inspection: { condition: 'DAMAGED', acceptedQty: '2.000', damagedQty: '0.000', notes: 'Crush damage confirmed at the counter; the full 2 kg is accepted for refund and set aside, not restocked.' },
    },
  },
  {
    key: 'mettupalayam-potato-pickup',
    customerKey: 'customer-mettupalayam',
    warehouseCode: 'WH-KOTA',
    fulfilment: 'PICKUP',
    lines: [
      { cropSlug: 'potato', grade: 'GRADE_2', qtyKg: '3.000' },
      { cropSlug: 'cabbage', grade: 'GRADE_2', qtyKg: '2.000' },
    ],
    target: 'PICKED_UP',
  },
];

/** A cart that is filled (items HELD against the ONLINE allocation, BR-22) and never checked out. */
export const STAGE_C_ACTIVE_CART = {
  customerKey: 'customer-mettupalayam',
  warehouseCode: 'WH-KOTA' as WarehouseCode,
  lines: [
    { cropSlug: 'carrot', grade: 'GRADE_1', qtyKg: '2.000' },
    { cropSlug: 'beans', grade: 'GRADE_1', qtyKg: '1.000' },
  ] as readonly DemoOrderLine[],
};
