/**
 * MOCK DATA for Inventory → Stock Overview. This is the ONLY place the mock lives: it is served by
 * `StockOverviewService`, whose methods return Observables shaped like HTTP calls, so going to the
 * API is a change to that one service file.
 *
 * Products 1–10 and the four KPI figures are taken from the approved design (SA-M9-S20 "Stock
 * Overview"). Products 11–30 are illustrative so the three-page pager works. Quantities are
 * `Quantity` decimal-kg strings, so the same parsing runs on mock and real data.
 *
 * The KPI figures are fixed design values and are deliberately NOT derived from the 30 rows
 * (126 products, 52,780 kg, 12 low-stock items describe the full catalogue, not this page set).
 */
import type { OverviewProduct, OverviewWarehouse } from './stock-overview.logic';
import type { StockOverviewCategory, StockOverviewSummary } from './stock-overview.service';

/** The four fixed warehouses (BR-23), in the design's column order. */
export const MOCK_STOCK_WAREHOUSES: readonly OverviewWarehouse[] = [
  { id: 'wh-ooty', name: 'Ooty', code: 'COO' },
  { id: 'wh-kotagiri', name: 'Kotagiri', code: 'KOT' },
  { id: 'wh-gudalur', name: 'Gudalur', code: 'GUD' },
  { id: 'wh-coonoor', name: 'Coonoor', code: 'CNR' },
];

export const MOCK_STOCK_CATEGORIES: readonly StockOverviewCategory[] = [
  { id: 'cat-vegetables', name: 'Vegetables' },
  { id: 'cat-fruits', name: 'Fruits' },
  { id: 'cat-leafy-greens', name: 'Leafy Greens' },
  { id: 'cat-herbs', name: 'Herbs' },
];

export const MOCK_STOCK_SUMMARY: StockOverviewSummary = {
  totalProducts: 126,
  warehouseCount: 4,
  totalStockKg: '52780.000',
  lowStockItems: 12,
};

type Four = readonly [number, number, number, number];

/** Whole-kg stock and reorder levels per warehouse (design column order) → an API-shaped product. */
function product(n: number, name: string, categoryId: string, stockKg: Four, reorderKg: Four): OverviewProduct {
  const category = MOCK_STOCK_CATEGORIES.find((c) => c.id === categoryId);
  return {
    id: `prd-${String(n).padStart(3, '0')}`,
    name,
    unit: 'KG',
    categoryId,
    categoryName: category?.name ?? categoryId,
    stocks: MOCK_STOCK_WAREHOUSES.map((w, i) => ({
      warehouseId: w.id,
      qtyKg: `${stockKg[i] ?? 0}.000`,
      reorderLevelKg: `${reorderKg[i] ?? 0}.000`,
    })),
  };
}

const VEG = 'cat-vegetables';
const FRUIT = 'cat-fruits';
const LEAFY = 'cat-leafy-greens';
const HERBS = 'cat-herbs';

export const MOCK_STOCK_PRODUCTS: readonly OverviewProduct[] = [
  // ---- From the design (page 1). Reorder levels put Beans @ KOT, Cauliflower @ COO and
  // ---- Capsicum @ KOT below their level — the cells the design highlights.
  product(1, 'Tomato G1', VEG, [120, 50, 40, 80], [40, 40, 30, 40]),
  product(2, 'Potato — Grade A', VEG, [1200, 850, 600, 1150], [400, 400, 300, 400]),
  product(3, 'Cabbage', VEG, [300, 250, 200, 320], [150, 150, 100, 150]),
  product(4, 'Carrot', VEG, [480, 350, 260, 420], [200, 150, 120, 150]),
  product(5, 'Beans', VEG, [220, 180, 120, 210], [100, 200, 100, 100]),
  product(6, 'Apples — Local', FRUIT, [650, 500, 450, 700], [300, 250, 200, 300]),
  product(7, 'Onion', VEG, [1000, 900, 820, 1050], [400, 400, 300, 400]),
  product(8, 'Beetroot', VEG, [150, 120, 100, 160], [80, 60, 50, 80]),
  product(9, 'Cauliflower', VEG, [380, 300, 260, 340], [400, 150, 120, 150]),
  product(10, 'Capsicum', VEG, [200, 180, 150, 220], [100, 200, 100, 100]),
  // ---- Illustrative (pages 2–3).
  product(11, 'Leeks', VEG, [260, 140, 90, 180], [100, 100, 100, 100]),
  product(12, 'Garlic', VEG, [340, 210, 160, 280], [150, 100, 100, 100]),
  product(13, 'Ginger', VEG, [180, 120, 0, 150], [80, 60, 50, 60]),
  product(14, 'Broccoli', VEG, [140, 90, 70, 110], [60, 50, 50, 50]),
  product(15, 'Green Peas', VEG, [320, 260, 190, 240], [120, 100, 100, 100]),
  product(16, 'Radish', VEG, [110, 80, 60, 95], [60, 50, 40, 50]),
  product(17, 'Turnip', VEG, [90, 70, 40, 85], [50, 40, 50, 40]),
  product(18, 'Knol-Khol', VEG, [75, 60, 45, 70], [40, 30, 30, 30]),
  product(19, 'Mushroom — Button', VEG, [60, 40, 30, 50], [30, 25, 20, 25]),
  product(20, 'Zucchini', VEG, [85, 55, 35, 70], [40, 30, 30, 30]),
  product(21, 'Spinach', LEAFY, [95, 70, 55, 80], [40, 40, 30, 40]),
  product(22, 'Lettuce — Iceberg', LEAFY, [70, 45, 0, 60], [30, 25, 20, 25]),
  product(23, 'Spring Onion', LEAFY, [120, 90, 70, 100], [50, 40, 40, 40]),
  product(24, 'Coriander', HERBS, [80, 60, 25, 70], [30, 30, 30, 30]),
  product(25, 'Mint', HERBS, [50, 40, 30, 45], [20, 20, 20, 20]),
  product(26, 'Strawberry', FRUIT, [140, 110, 60, 90], [60, 50, 40, 50]),
  product(27, 'Plums', FRUIT, [220, 180, 120, 200], [100, 80, 60, 80]),
  product(28, 'Pears', FRUIT, [260, 190, 150, 230], [100, 80, 60, 80]),
  product(29, 'Passion Fruit', FRUIT, [90, 70, 50, 40], [40, 30, 30, 50]),
  product(30, 'Avocado', FRUIT, [110, 60, 40, 85], [50, 40, 30, 40]),
];
