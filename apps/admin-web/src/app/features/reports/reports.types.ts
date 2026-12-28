/** Shapes of the APIs the Reports views read (docs/openapi.yaml): only what a view shows. Money and kilograms are decimal strings. */
export interface DayCount {
  date: string;
  count: number;
}

export interface DayTotal extends DayCount {
  total: string;
}

interface ReportHead {
  from: string;
  to: string;
  warehouseId: string | null;
}

export interface StatusCount {
  status: string;
  count: number;
}

export interface SalesReportDto extends ReportHead {
  count: number;
  total: string;
  averageOrderValue: string;
  byDay: readonly DayTotal[];
  byChannel: readonly { channel: string; count: number; total: string }[];
  byStatus: readonly StatusCount[];
}

export interface InventoryReportDto {
  from: string | null;
  to: string | null;
  warehouseId: string | null;
  items: readonly { cropId: string; name: string; totalQty: string; batchCount: number }[];
}

export interface ReceivingReportDto extends ReportHead {
  byDay: readonly (DayCount & { status: string })[];
}

export interface CustomersReportDto extends ReportHead {
  customersWithOrders: number;
  newCustomers: number;
  byDay: readonly DayCount[];
}

export interface CashTopupsReportDto extends ReportHead {
  count: number;
  total: string;
  byDay: readonly DayTotal[];
}

export interface ReturnsReportDto extends ReportHead {
  byStatus: readonly StatusCount[];
  byDay: readonly DayCount[];
  refundedTotal: string;
}

interface FinanceReportHead {
  from: string;
  to: string;
  summary: { count: number; total: string };
  byDay: readonly DayTotal[];
  byPaymentMethod: readonly { paymentMethod: string | null; count: number; total: string }[];
}

export interface RevenueReportDto extends FinanceReportHead {
  byChannel: readonly { channel: string; count: number; total: string }[];
}

export interface ExpensesReportDto extends FinanceReportHead {
  byCategory: readonly { category: string; count: number; total: string }[];
}

/** The answer of each report endpoint. */
export interface ReportDtos {
  sales: SalesReportDto;
  inventory: InventoryReportDto;
  receiving: ReceivingReportDto;
  customers: CustomersReportDto;
  cashTopups: CashTopupsReportDto;
  revenue: RevenueReportDto;
  expenses: ExpensesReportDto;
  returns: ReturnsReportDto;
}

export interface WarehouseDto {
  id: string;
  code: string;
  name: string;
  capacityKg?: string | null;
}

export interface WarehouseCapacityDto {
  warehouseId: string;
  capacityKg: string | null;
  usedKg: string;
  utilizationPercent: number | null;
}

/** GET /admin/alerts. The API sends no severity. */
export interface AlertDto {
  /** Passed back verbatim to dismiss. */
  itemKey: string;
  type: string;
  warehouseId: string;
}

export interface FarmerCounts {
  pendingApplications: number;
  activeFarmers: number;
}

export interface FarmerDto {
  id: string;
  tohfaFarmerId: string;
  fullName: string;
  accountStatus: string;
  /** 0-100 (BR-06); null when never rated. */
  overallRating: number | null;
  zone: { name: string } | null;
}
