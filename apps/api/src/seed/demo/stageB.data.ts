/**
 * Stage B fixtures: what TOHFA pays farmers, what it sells for, and what moves through the
 * warehouses. Every amount is a Money string (rupees with exactly two decimals, integer paise
 * underneath; see packages/shared-types/src/money.ts) and every quantity a 3-decimal kg string,
 * which is the wire format the services validate.
 *
 * The real money model, nothing invented: the farmer is paid the purchase order's agreed price per
 * accepted kg; the customer pays the retail price; both are capped by the fair-price ceiling
 * (BR-07, BR-09). No commission, fee or tax figure appears here.
 */

export type ProduceGrade = 'GRADE_1' | 'GRADE_2' | 'GRADE_3';

/** Staff the stage acts as. Each holds exactly one admin role (BR-135). Password: DEMO_PASSWORD. */
export const STAGE_B_STAFF = [
  {
    key: 'superadmin',
    fullName: 'Demo Super Admin',
    email: 'demo.superadmin@tohfa.demo',
    mobile: '+919871100091',
    roleCode: 'SUPER_ADMIN',
    warehouseCode: null,
  },
  {
    key: 'main-wh-admin',
    fullName: 'Demo Main Warehouse Admin (Ooty)',
    email: 'demo.mainwh@tohfa.demo',
    mobile: '+919871100092',
    roleCode: 'MAIN_WH_ADMIN',
    // Unassigned, like 003_dev_users.sql's Main admin: a Main admin reaches every warehouse.
    warehouseCode: null,
  },
  {
    key: 'kotagiri-wh-admin',
    fullName: 'Demo Sub Warehouse Admin (Kotagiri)',
    email: 'demo.kotagiriwh@tohfa.demo',
    mobile: '+919871100093',
    roleCode: 'SUB_WH_ADMIN',
    warehouseCode: 'WH-KOTA',
  },
] as const;

export type StaffKey = (typeof STAGE_B_STAFF)[number]['key'];

/**
 * Fair-price ceilings (set by the Super Admin, BR-07) and retail prices (Super Admin only, BR-09,
 * always at or below the ceiling). `retail: null` = a ceiling only (the crop x grade is bought but
 * not sold online yet). `pack` is the display sales unit on crop_master (packSize + packUnit); the
 * ordering unit stays kg.
 */
export interface DemoPriceSpec {
  cropSlug: string;
  grade: ProduceGrade;
  ceiling: string;
  retail: string | null;
}

export const STAGE_B_PRICES: readonly DemoPriceSpec[] = [
  { cropSlug: 'carrot', grade: 'GRADE_1', ceiling: '80.00', retail: '76.00' },
  { cropSlug: 'carrot', grade: 'GRADE_2', ceiling: '65.00', retail: '60.00' },
  { cropSlug: 'cabbage', grade: 'GRADE_1', ceiling: '45.00', retail: '42.00' },
  { cropSlug: 'cabbage', grade: 'GRADE_2', ceiling: '35.00', retail: '32.00' },
  { cropSlug: 'potato', grade: 'GRADE_1', ceiling: '60.00', retail: '56.00' },
  { cropSlug: 'potato', grade: 'GRADE_2', ceiling: '48.00', retail: '44.00' },
  { cropSlug: 'beans', grade: 'GRADE_1', ceiling: '110.00', retail: '104.00' },
  { cropSlug: 'beans', grade: 'GRADE_2', ceiling: '90.00', retail: '84.00' },
  { cropSlug: 'beetroot', grade: 'GRADE_1', ceiling: '70.00', retail: '64.00' },
  { cropSlug: 'beetroot', grade: 'GRADE_2', ceiling: '55.00', retail: '50.00' },
  { cropSlug: 'cauliflower', grade: 'GRADE_1', ceiling: '80.00', retail: '74.00' },
  { cropSlug: 'cauliflower', grade: 'GRADE_2', ceiling: '65.00', retail: null },
  { cropSlug: 'avocado', grade: 'GRADE_1', ceiling: '280.00', retail: '260.00' },
  { cropSlug: 'avocado', grade: 'GRADE_2', ceiling: '220.00', retail: '200.00' },
  { cropSlug: 'banana', grade: 'GRADE_1', ceiling: '100.00', retail: null },
  { cropSlug: 'banana', grade: 'GRADE_2', ceiling: '90.00', retail: '84.00' },
  { cropSlug: 'tea', grade: 'GRADE_1', ceiling: '900.00', retail: '850.00' },
  { cropSlug: 'coffee', grade: 'GRADE_1', ceiling: '650.00', retail: '620.00' },
  { cropSlug: 'pepper', grade: 'GRADE_1', ceiling: '750.00', retail: '720.00' },
  { cropSlug: 'pepper', grade: 'GRADE_2', ceiling: '620.00', retail: '590.00' },
  { cropSlug: 'plum', grade: 'GRADE_1', ceiling: '160.00', retail: null },
  { cropSlug: 'pear', grade: 'GRADE_1', ceiling: '140.00', retail: null },
];

/**
 * Customer-facing display metadata, written through the crop-taxonomy admin path and only into
 * fields that are still empty. BR-16: `originRegion` names the district only, never a village,
 * farm or farmer, and the image is the catalog's own CDN key (catalog.image.ts), never an upload.
 */
export interface DemoCropDisplaySpec {
  cropSlug: string;
  iconKey: string;
  packSize: number;
  packUnit: 'KG' | 'G' | 'PIECE' | 'BUNCH' | 'DOZEN' | 'PACK';
  tasteNotes: string;
  harvestSeason: string;
}

export const DEMO_ORIGIN_REGION = 'The Nilgiris';

export const STAGE_B_CROP_DISPLAY: readonly DemoCropDisplaySpec[] = [
  { cropSlug: 'carrot', iconKey: 'carrot', packSize: 1, packUnit: 'KG', tasteNotes: 'Sweet, crunchy hill carrots', harvestSeason: 'Year round, best Nov-Feb' },
  { cropSlug: 'cabbage', iconKey: 'cabbage', packSize: 1, packUnit: 'PIECE', tasteNotes: 'Tight, crisp heads', harvestSeason: 'Oct-Mar' },
  { cropSlug: 'potato', iconKey: 'potato', packSize: 1, packUnit: 'KG', tasteNotes: 'Floury, good for mash and curries', harvestSeason: 'Year round' },
  { cropSlug: 'beans', iconKey: 'beans', packSize: 500, packUnit: 'G', tasteNotes: 'Tender, stringless green beans', harvestSeason: 'Sep-Feb' },
  { cropSlug: 'beetroot', iconKey: 'beetroot', packSize: 1, packUnit: 'KG', tasteNotes: 'Earthy and sweet', harvestSeason: 'Oct-Mar' },
  { cropSlug: 'cauliflower', iconKey: 'cauliflower', packSize: 1, packUnit: 'PIECE', tasteNotes: 'Firm white curds', harvestSeason: 'Nov-Feb' },
  { cropSlug: 'avocado', iconKey: 'avocado', packSize: 2, packUnit: 'PIECE', tasteNotes: 'Buttery hill avocados', harvestSeason: 'Jun-Jan' },
  { cropSlug: 'banana', iconKey: 'banana', packSize: 1, packUnit: 'DOZEN', tasteNotes: 'Nendran: firm, good for chips and steaming', harvestSeason: 'Year round' },
  { cropSlug: 'tea', iconKey: 'tea', packSize: 250, packUnit: 'G', tasteNotes: 'Bright, brisk high-grown tea', harvestSeason: 'Year round' },
  { cropSlug: 'coffee', iconKey: 'coffee', packSize: 250, packUnit: 'G', tasteNotes: 'Shade-grown arabica, mild and nutty', harvestSeason: 'Dec-Feb' },
  { cropSlug: 'pepper', iconKey: 'pepper', packSize: 100, packUnit: 'G', tasteNotes: 'Bold, pungent black pepper', harvestSeason: 'Dec-Mar' },
];

export type ListingOutcome =
  /** Approved at the asking price -> delivery on the token -> quality check -> purchase order -> batch. */
  | 'STOCKED'
  /** Admin counters, the farmer rejects the counter, the admin then approves at the asking price. */
  | 'NEGOTIATED_STOCKED'
  /** Admin counters and the farmer accepts (ACCEPTED, waiting for the delivery). */
  | 'COUNTER_ACCEPTED'
  /** Admin counter waiting for the farmer. */
  | 'COUNTER_PENDING'
  | 'REJECTED'
  | 'WITHDRAWN'
  | 'PENDING';

export interface DemoQcSpec {
  acceptedKg: string;
  rejectedKg: string;
  rejectionReasonCode?: 'PHYSICAL_DAMAGE' | 'SPOILAGE' | 'BELOW_GRADE';
  rejectionReason?: string;
}

export interface DemoDeliverySpec {
  grossKg: string;
  vehicleNumber: string;
  packageCount: number;
  packageUnit: 'CRATE' | 'BAG' | 'SACK' | 'BOX';
  /** BR-321: required when less than the agreed quantity arrives. */
  shortfallReason?: 'PARTIAL_HARVEST';
  /** Omitted: the goods are at the dock awaiting their quality check. */
  qc?: DemoQcSpec;
}

export interface DemoAdjustmentSpec {
  type: 'DAMAGE' | 'SHRINKAGE' | 'EXPIRY';
  /** Negative: these remove stock. `'ALL'` removes whatever the batch still holds. */
  qtyDeltaKg: string | 'ALL';
  reason: string;
}

export interface DemoListingSpec {
  /** Stable key; also the natural key's tie-breaker (see stageB.ts findListing). */
  key: string;
  farmerKey: string;
  cropSlug: string;
  grade: ProduceGrade;
  quantityKg: string;
  askingPricePerKg: string;
  /** Delivery destination for the purchase order. */
  warehouseCode: 'WH-OOTY' | 'WH-KOTA' | 'WH-COON';
  outcome: ListingOutcome;
  counter?: { pricePerKg: string; quantityKg: string; message: string };
  rejection?: {
    reasonCode: 'QUALITY_CONCERN' | 'PRICE_UNACCEPTABLE' | 'NO_DEMAND' | 'CERT_ISSUE' | 'DUPLICATE' | 'OTHER';
    reason: string;
  };
  deliveries?: DemoDeliverySpec[];
  adjustment?: DemoAdjustmentSpec;
}

const KOTA = 'WH-KOTA' as const;
const OOTY = 'WH-OOTY' as const;
const COON = 'WH-COON' as const;

export const STAGE_B_LISTINGS: readonly DemoListingSpec[] = [
  // --- Mahalingam Bellie, Kotagiri -> Kotagiri sub-warehouse
  {
    key: 'kotagiri-carrot-g1', farmerKey: 'farmer-kotagiri', cropSlug: 'carrot', grade: 'GRADE_1',
    quantityKg: '400.000', askingPricePerKg: '48.00', warehouseCode: KOTA, outcome: 'STOCKED',
    deliveries: [{ grossKg: '400.000', vehicleNumber: 'TN43 AB 1021', packageCount: 20, packageUnit: 'CRATE',
      qc: { acceptedKg: '388.000', rejectedKg: '12.000', rejectionReasonCode: 'PHYSICAL_DAMAGE', rejectionReason: 'Split and forked roots' } }],
  },
  {
    key: 'kotagiri-carrot-g2', farmerKey: 'farmer-kotagiri', cropSlug: 'carrot', grade: 'GRADE_2',
    quantityKg: '200.000', askingPricePerKg: '36.00', warehouseCode: KOTA, outcome: 'STOCKED',
    deliveries: [{ grossKg: '200.000', vehicleNumber: 'TN43 AB 1021', packageCount: 10, packageUnit: 'CRATE',
      qc: { acceptedKg: '200.000', rejectedKg: '0.000' } }],
  },
  {
    key: 'kotagiri-cabbage-g1', farmerKey: 'farmer-kotagiri', cropSlug: 'cabbage', grade: 'GRADE_1',
    quantityKg: '500.000', askingPricePerKg: '24.00', warehouseCode: KOTA, outcome: 'STOCKED',
    deliveries: [{ grossKg: '500.000', vehicleNumber: 'TN43 AB 1021', packageCount: 25, packageUnit: 'SACK',
      qc: { acceptedKg: '480.000', rejectedKg: '20.000', rejectionReasonCode: 'SPOILAGE', rejectionReason: 'Soft rot on outer leaves' } }],
  },
  {
    key: 'kotagiri-beetroot-g2', farmerKey: 'farmer-kotagiri', cropSlug: 'beetroot', grade: 'GRADE_2',
    quantityKg: '60.000', askingPricePerKg: '28.00', warehouseCode: KOTA, outcome: 'STOCKED',
    deliveries: [{ grossKg: '60.000', vehicleNumber: 'TN43 AB 1021', packageCount: 3, packageUnit: 'CRATE',
      qc: { acceptedKg: '60.000', rejectedKg: '0.000' } }],
    // Out of stock: the whole batch is written off through an approved adjustment.
    adjustment: { type: 'DAMAGE', qtyDeltaKg: 'ALL', reason: 'Crates crushed when a cold-room rack collapsed' },
  },
  {
    key: 'kotagiri-potato-g1', farmerKey: 'farmer-kotagiri', cropSlug: 'potato', grade: 'GRADE_1',
    quantityKg: '450.000', askingPricePerKg: '33.00', warehouseCode: KOTA, outcome: 'NEGOTIATED_STOCKED',
    counter: { pricePerKg: '30.00', quantityKg: '450.000', message: 'Market is soft this week; can you do 30?' },
    deliveries: [{ grossKg: '450.000', vehicleNumber: 'TN43 AB 1021', packageCount: 9, packageUnit: 'BAG',
      qc: { acceptedKg: '440.000', rejectedKg: '10.000', rejectionReasonCode: 'BELOW_GRADE', rejectionReason: 'Undersized tubers' } }],
  },
  {
    key: 'kotagiri-carrot-g1-next', farmerKey: 'farmer-kotagiri', cropSlug: 'carrot', grade: 'GRADE_1',
    quantityKg: '150.000', askingPricePerKg: '47.00', warehouseCode: KOTA, outcome: 'PENDING',
  },
  // Approved, nothing delivered yet: the farmer holds a delivery token for Kotagiri (BR-335; no
  // `deliveries`, so no goods receipt and no purchase order exists).
  {
    key: 'kotagiri-carrot-g1-incoming', farmerKey: 'farmer-kotagiri', cropSlug: 'carrot', grade: 'GRADE_1',
    quantityKg: '250.000', askingPricePerKg: '47.00', warehouseCode: KOTA, outcome: 'STOCKED',
  },
  {
    key: 'kotagiri-cabbage-g1-incoming', farmerKey: 'farmer-kotagiri', cropSlug: 'cabbage', grade: 'GRADE_1',
    quantityKg: '350.000', askingPricePerKg: '23.00', warehouseCode: KOTA, outcome: 'STOCKED',
  },
  {
    key: 'kotagiri-potato-g1-incoming', farmerKey: 'farmer-kotagiri', cropSlug: 'potato', grade: 'GRADE_1',
    quantityKg: '300.000', askingPricePerKg: '32.00', warehouseCode: KOTA, outcome: 'STOCKED',
  },
  {
    key: 'kotagiri-beetroot-g2-incoming', farmerKey: 'farmer-kotagiri', cropSlug: 'beetroot', grade: 'GRADE_2',
    quantityKg: '120.000', askingPricePerKg: '27.00', warehouseCode: KOTA, outcome: 'STOCKED',
  },
  // Coonoor sub-warehouse incoming shipments: accepted, nothing delivered yet.
  {
    key: 'coonoor-cauliflower-g1-incoming', farmerKey: 'farmer-coonoor', cropSlug: 'cauliflower', grade: 'GRADE_1',
    quantityKg: '200.000', askingPricePerKg: '41.00', warehouseCode: COON, outcome: 'STOCKED',
  },
  {
    key: 'coonoor-beetroot-g1-incoming', farmerKey: 'farmer-coonoor', cropSlug: 'beetroot', grade: 'GRADE_1',
    quantityKg: '180.000', askingPricePerKg: '37.00', warehouseCode: COON, outcome: 'STOCKED',
  },
  {
    key: 'coonoor-pear-g1-incoming', farmerKey: 'farmer-coonoor', cropSlug: 'pear', grade: 'GRADE_1',
    quantityKg: '90.000', askingPricePerKg: '58.00', warehouseCode: COON, outcome: 'STOCKED',
  },
  {
    key: 'coonoor-tea-g1-incoming', farmerKey: 'farmer-coonoor', cropSlug: 'tea', grade: 'GRADE_1',
    quantityKg: '50.000', askingPricePerKg: '510.00', warehouseCode: COON, outcome: 'STOCKED',
  },


  // --- Nanjammal Krishnan, Coonoor -> Ooty main warehouse
  {
    key: 'coonoor-cauliflower-g1', farmerKey: 'farmer-coonoor', cropSlug: 'cauliflower', grade: 'GRADE_1',
    quantityKg: '300.000', askingPricePerKg: '42.00', warehouseCode: OOTY, outcome: 'STOCKED',
    deliveries: [{ grossKg: '300.000', vehicleNumber: 'TN43 C 4410', packageCount: 15, packageUnit: 'CRATE',
      qc: { acceptedKg: '290.000', rejectedKg: '10.000', rejectionReasonCode: 'PHYSICAL_DAMAGE', rejectionReason: 'Bruised curds' } }],
  },
  {
    key: 'coonoor-tea-g1', farmerKey: 'farmer-coonoor', cropSlug: 'tea', grade: 'GRADE_1',
    quantityKg: '80.000', askingPricePerKg: '520.00', warehouseCode: OOTY, outcome: 'STOCKED',
    deliveries: [{ grossKg: '80.000', vehicleNumber: 'TN43 C 4410', packageCount: 8, packageUnit: 'BOX',
      qc: { acceptedKg: '80.000', rejectedKg: '0.000' } }],
  },
  {
    key: 'coonoor-beetroot-g1', farmerKey: 'farmer-coonoor', cropSlug: 'beetroot', grade: 'GRADE_1',
    quantityKg: '250.000', askingPricePerKg: '38.00', warehouseCode: OOTY, outcome: 'STOCKED',
    deliveries: [{ grossKg: '250.000', vehicleNumber: 'TN43 C 4410', packageCount: 13, packageUnit: 'CRATE',
      qc: { acceptedKg: '245.000', rejectedKg: '5.000', rejectionReasonCode: 'PHYSICAL_DAMAGE', rejectionReason: 'Cracked roots' } }],
  },
  {
    key: 'coonoor-cauliflower-g2', farmerKey: 'farmer-coonoor', cropSlug: 'cauliflower', grade: 'GRADE_2',
    quantityKg: '150.000', askingPricePerKg: '34.00', warehouseCode: OOTY, outcome: 'STOCKED',
    // At the dock: received, quality check still to do.
    deliveries: [{ grossKg: '150.000', vehicleNumber: 'TN43 C 4410', packageCount: 8, packageUnit: 'CRATE' }],
  },
  {
    key: 'coonoor-plum-g1', farmerKey: 'farmer-coonoor', cropSlug: 'plum', grade: 'GRADE_1',
    quantityKg: '100.000', askingPricePerKg: '70.00', warehouseCode: OOTY, outcome: 'REJECTED',
    rejection: { reasonCode: 'NO_DEMAND', reason: 'Plums are out of season for our customers this month.' },
  },
  {
    key: 'coonoor-pear-g1', farmerKey: 'farmer-coonoor', cropSlug: 'pear', grade: 'GRADE_1',
    quantityKg: '120.000', askingPricePerKg: '60.00', warehouseCode: OOTY, outcome: 'WITHDRAWN',
  },

  // --- Joseph Varghese, Gudalur -> Ooty main warehouse
  {
    key: 'gudalur-avocado-g1', farmerKey: 'farmer-gudalur', cropSlug: 'avocado', grade: 'GRADE_1',
    quantityKg: '200.000', askingPricePerKg: '160.00', warehouseCode: OOTY, outcome: 'STOCKED',
    deliveries: [{ grossKg: '200.000', vehicleNumber: 'TN43 G 7782', packageCount: 20, packageUnit: 'CRATE',
      qc: { acceptedKg: '196.000', rejectedKg: '4.000', rejectionReasonCode: 'PHYSICAL_DAMAGE', rejectionReason: 'Skin punctures' } }],
  },
  {
    key: 'gudalur-avocado-g2', farmerKey: 'farmer-gudalur', cropSlug: 'avocado', grade: 'GRADE_2',
    quantityKg: '120.000', askingPricePerKg: '120.00', warehouseCode: OOTY, outcome: 'STOCKED',
    deliveries: [{ grossKg: '120.000', vehicleNumber: 'TN43 G 7782', packageCount: 12, packageUnit: 'CRATE',
      qc: { acceptedKg: '120.000', rejectedKg: '0.000' } }],
  },
  {
    key: 'gudalur-pepper-g1', farmerKey: 'farmer-gudalur', cropSlug: 'pepper', grade: 'GRADE_1',
    quantityKg: '150.000', askingPricePerKg: '480.00', warehouseCode: OOTY, outcome: 'STOCKED',
    // Short delivery: 90 of the 150 kg agreed arrived, so 90 kg is what gets ordered.
    deliveries: [{ grossKg: '90.000', shortfallReason: 'PARTIAL_HARVEST', vehicleNumber: 'TN43 G 7782', packageCount: 3, packageUnit: 'SACK',
      qc: { acceptedKg: '90.000', rejectedKg: '0.000' } }],
  },
  {
    key: 'gudalur-coffee-g1', farmerKey: 'farmer-gudalur', cropSlug: 'coffee', grade: 'GRADE_1',
    quantityKg: '200.000', askingPricePerKg: '380.00', warehouseCode: OOTY, outcome: 'STOCKED',
    deliveries: [{ grossKg: '200.000', vehicleNumber: 'TN43 G 7782', packageCount: 4, packageUnit: 'SACK',
      qc: { acceptedKg: '200.000', rejectedKg: '0.000' } }],
  },
  {
    key: 'gudalur-banana-g2', farmerKey: 'farmer-gudalur', cropSlug: 'banana', grade: 'GRADE_2',
    quantityKg: '300.000', askingPricePerKg: '52.00', warehouseCode: OOTY, outcome: 'STOCKED',
    deliveries: [{ grossKg: '300.000', vehicleNumber: 'TN43 G 7782', packageCount: 12, packageUnit: 'BOX',
      qc: { acceptedKg: '290.000', rejectedKg: '10.000', rejectionReasonCode: 'SPOILAGE', rejectionReason: 'Over-ripe hands' } }],
  },
  {
    key: 'gudalur-banana-g1', farmerKey: 'farmer-gudalur', cropSlug: 'banana', grade: 'GRADE_1',
    quantityKg: '150.000', askingPricePerKg: '58.00', warehouseCode: OOTY, outcome: 'COUNTER_PENDING',
    counter: { pricePerKg: '54.00', quantityKg: '150.000', message: 'We can take all 150 kg at 54.' },
  },

  // --- Kamala Jogi, Kil Kotagiri -> Kotagiri sub-warehouse
  {
    key: 'kilkotagiri-beans-g1', farmerKey: 'farmer-kil-kotagiri', cropSlug: 'beans', grade: 'GRADE_1',
    quantityKg: '300.000', askingPricePerKg: '62.00', warehouseCode: KOTA, outcome: 'STOCKED',
    deliveries: [{ grossKg: '300.000', vehicleNumber: 'TN43 K 3307', packageCount: 15, packageUnit: 'CRATE',
      qc: { acceptedKg: '292.000', rejectedKg: '8.000', rejectionReasonCode: 'PHYSICAL_DAMAGE', rejectionReason: 'Broken pods' } }],
  },
  {
    key: 'kilkotagiri-beans-g2', farmerKey: 'farmer-kil-kotagiri', cropSlug: 'beans', grade: 'GRADE_2',
    quantityKg: '120.000', askingPricePerKg: '48.00', warehouseCode: KOTA, outcome: 'STOCKED',
    deliveries: [{ grossKg: '120.000', vehicleNumber: 'TN43 K 3307', packageCount: 6, packageUnit: 'CRATE',
      qc: { acceptedKg: '118.000', rejectedKg: '2.000', rejectionReasonCode: 'BELOW_GRADE', rejectionReason: 'Over-mature pods' } }],
    // Low stock: moisture loss in storage, approved through the maker-checker adjustment flow.
    adjustment: { type: 'SHRINKAGE', qtyDeltaKg: '-75.000', reason: 'Moisture loss over three days in storage' },
  },
  {
    key: 'kilkotagiri-potato-g2', farmerKey: 'farmer-kil-kotagiri', cropSlug: 'potato', grade: 'GRADE_2',
    quantityKg: '300.000', askingPricePerKg: '25.00', warehouseCode: KOTA, outcome: 'STOCKED',
    deliveries: [{ grossKg: '300.000', vehicleNumber: 'TN43 K 3307', packageCount: 6, packageUnit: 'BAG',
      qc: { acceptedKg: '300.000', rejectedKg: '0.000' } }],
  },
  {
    key: 'kilkotagiri-pepper-g2', farmerKey: 'farmer-kil-kotagiri', cropSlug: 'pepper', grade: 'GRADE_2',
    quantityKg: '60.000', askingPricePerKg: '390.00', warehouseCode: KOTA, outcome: 'STOCKED',
    // Small lot: its ONLINE share is under the low-stock threshold from the start.
    deliveries: [{ grossKg: '60.000', vehicleNumber: 'TN43 K 3307', packageCount: 2, packageUnit: 'SACK',
      qc: { acceptedKg: '60.000', rejectedKg: '0.000' } }],
  },
  {
    key: 'kilkotagiri-cabbage-g2', farmerKey: 'farmer-kil-kotagiri', cropSlug: 'cabbage', grade: 'GRADE_2',
    quantityKg: '250.000', askingPricePerKg: '17.00', warehouseCode: KOTA, outcome: 'STOCKED',
    deliveries: [{ grossKg: '250.000', vehicleNumber: 'TN43 K 3307', packageCount: 10, packageUnit: 'SACK',
      qc: { acceptedKg: '250.000', rejectedKg: '0.000' } }],
  },
  {
    key: 'kilkotagiri-beans-g1-lot2', farmerKey: 'farmer-kil-kotagiri', cropSlug: 'beans', grade: 'GRADE_1',
    quantityKg: '100.000', askingPricePerKg: '60.00', warehouseCode: KOTA, outcome: 'COUNTER_ACCEPTED',
    counter: { pricePerKg: '56.00', quantityKg: '100.000', message: 'Second lot this week: 56 for the full 100 kg?' },
  },
];
