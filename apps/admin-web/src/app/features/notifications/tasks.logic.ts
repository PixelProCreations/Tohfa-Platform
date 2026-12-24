/**
 * Assigned Tasks (BR-77, BR-78): the caller's live work items, reached from the "Assigned Tasks"
 * row under System Messages on the Notifications screen, as on the Super Admin phone. Mirrored
 * from origin/Dev apps/mobile/src/roles/admin/api/tasks.ts and
 * screens/warehouse/dashboard-home-more/{mappers_tasks.ts, mappers_dashboardHome.ts,
 * TaskActionCenterScreen.tsx, TaskDetailScreen.tsx}.
 *
 * Endpoints (docs/openapi.yaml, all `task.own.view`):
 *   GET  /admin/tasks?type&warehouseId&state=open|done&cursor&limit -> { items, page }
 *   GET  /admin/tasks/summary?warehouseId                          -> { open, byType }
 *   POST /admin/tasks/{itemKey}/done                                -> TaskAlertState
 *
 * Tasks are derived by the server from existing records; there is no single-task GET, no
 * priority, assignee or "in progress" state, so none is shown. A task payload carries no OTP
 * value and none is ever fetched. Marking done moves no money; the Idempotency-Key is sent
 * because mobile sends one (useIdempotencyKey), so a retry after a lost response is harmless.
 */
import { formatKg, parseKgToGrams } from '../approvals/approvals.logic';
import { formatAdminDate, formatAdminDay } from './notifications.logic';
import { nt, type NotificationsStringKey } from './notifications.strings';

export const TASK_VIEW_PERMISSION = 'task.own.view';

// ─── DTOs (docs/openapi.yaml TaskItem, TaskSummary, TaskAlertState) ──────────

export type TaskType =
  | 'RETURN_INSPECTION'
  | 'RETURN_APPROVAL'
  | 'GOODS_RECEIPT_QC'
  | 'ORDER_PACK'
  | 'ORDER_DISPATCH'
  | 'ORDER_PICKUP_OTP';

export type WorklistRefType = 'RETURN_REQUEST' | 'GOODS_RECEIPT' | 'ORDER' | 'INVENTORY_BATCH' | 'WAREHOUSE';

export interface TaskItemDto {
  itemKey: string;
  type: TaskType;
  titleKey: string;
  refType: WorklistRefType;
  refId: string;
  warehouseId: string;
  createdAt: string;
  dueOn: string | null;
  params: Record<string, string | number | boolean | null>;
  state: 'OPEN' | 'DONE';
}

export interface TaskListDto {
  items: TaskItemDto[];
  page: { nextCursor: string | null; hasMore: boolean };
}

export interface TaskSummaryDto {
  open: number;
  byType: Partial<Record<TaskType, number>> & Readonly<Record<string, number>>;
}

export interface TaskAlertStateDto {
  itemKey: string;
  state: 'DONE' | 'DISMISSED' | 'SNOOZED';
  snoozedUntil: string | null;
  updatedAt: string;
}

// ─── Query params and paths ──────────────────────────────────────────────────

/** The Open / Done chips; each maps 1:1 to GET /admin/tasks?state=. */
export type TaskStateFilter = 'open' | 'done';
export const TASK_STATE_FILTERS: readonly TaskStateFilter[] = ['open', 'done'];
export const TASK_FILTER_LABEL_KEY: Record<TaskStateFilter, NotificationsStringKey> = {
  open: 'dashboardHome.task.filter.open',
  done: 'dashboardHome.task.filter.done',
};

export function taskStateParam(filter: TaskStateFilter): 'open' | 'done' {
  return filter;
}

export interface ListTasksParams {
  type?: TaskType | undefined;
  warehouseId?: string | undefined;
  state?: 'open' | 'done' | undefined;
  cursor?: string | undefined;
  limit?: number | undefined;
}

export function taskListQueryParams(params: ListTasksParams): Record<string, string> {
  const out: Record<string, string> = {};
  if (params.type !== undefined) out['type'] = params.type;
  if (params.warehouseId !== undefined) out['warehouseId'] = params.warehouseId;
  if (params.state !== undefined) out['state'] = params.state;
  if (params.cursor !== undefined) out['cursor'] = params.cursor;
  if (params.limit !== undefined) out['limit'] = String(params.limit);
  return out;
}

export function taskSummaryQueryParams(params: { warehouseId?: string | undefined }): Record<string, string> {
  return params.warehouseId === undefined ? {} : { warehouseId: params.warehouseId };
}

/** itemKey is `<TYPE>:<uuid>`; the colon is encoded as mobile does. */
export function taskDonePath(itemKey: string): string {
  return `/v1/admin/tasks/${encodeURIComponent(itemKey)}/done`;
}

export interface TaskIdempotencyKeys {
  keyFor(itemKey: string): string;
  reset(): void;
}

/** One key per task, reused across retries of that one action until reset (mobile useIdempotencyKey). */
export function createTaskIdempotencyKeys(generate: () => string): TaskIdempotencyKeys {
  let current: { itemKey: string; key: string } | null = null;
  return {
    keyFor(itemKey) {
      if (current === null || current.itemKey !== itemKey) current = { itemKey, key: generate() };
      return current.key;
    },
    reset() {
      current = null;
    },
  };
}

// ─── Rows ────────────────────────────────────────────────────────────────────

const TASK_TYPE_LABEL: Record<TaskType, NotificationsStringKey> = {
  RETURN_INSPECTION: 'dashboardHome.task.type.RETURN_INSPECTION',
  RETURN_APPROVAL: 'dashboardHome.task.type.RETURN_APPROVAL',
  GOODS_RECEIPT_QC: 'dashboardHome.task.type.GOODS_RECEIPT_QC',
  ORDER_PACK: 'dashboardHome.task.type.ORDER_PACK',
  ORDER_DISPATCH: 'dashboardHome.task.type.ORDER_DISPATCH',
  ORDER_PICKUP_OTP: 'dashboardHome.task.type.ORDER_PICKUP_OTP',
};

export function taskTypeLabel(type: string): string {
  return Object.prototype.hasOwnProperty.call(TASK_TYPE_LABEL, type)
    ? nt(TASK_TYPE_LABEL[type as TaskType])
    : nt('dashboardHome.task.type.unknown');
}

export interface TaskRow {
  itemKey: string;
  type: TaskType;
  typeLabel: string;
  /** "<type> · <ref code>", or the type alone when the params carry no code. */
  title: string;
  /** Human reference code from params, '' when none. */
  refCode: string;
  refId: string;
  details: string | null;
  /** "Due 25 Dec 2026", or null when the server sent no due date (never invented). */
  dueLabel: string | null;
  dueToday: boolean;
  createdLabel: string;
  done: boolean;
  warehouseId: string;
}

function stringParam(params: TaskItemDto['params'], keys: readonly string[]): string | undefined {
  for (const key of keys) {
    const value = params[key];
    if (typeof value === 'string' && value !== '') return value;
    if (typeof value === 'number') return String(value);
  }
  return undefined;
}

function kgLabel(value: string): string | null {
  const grams = parseKgToGrams(value);
  return grams === null ? null : formatKg(grams);
}

function taskDetails(dto: TaskItemDto): string | null {
  const produce = stringParam(dto.params, ['produce', 'cropName', 'productName']);
  const qtyRaw = stringParam(dto.params, ['grossQtyKg', 'qtyKg']);
  const qty = qtyRaw === undefined ? null : kgLabel(qtyRaw) ?? qtyRaw;
  const customer = stringParam(dto.params, ['customerName', 'customer']);
  const parts: string[] = [];
  if (produce !== undefined && qty !== null) parts.push(nt('dashboardHome.task.produceQty', { produce, qty }));
  else if (produce !== undefined) parts.push(produce);
  else if (qty !== null) parts.push(qty);
  if (customer !== undefined) parts.push(nt('dashboardHome.task.customer', { customer }));
  return parts.length > 0 ? parts.join(' · ') : null;
}

const IST_OFFSET_MS = (5 * 60 + 30) * 60 * 1000;

function istDateString(now: Date): string {
  return new Date(now.getTime() + IST_OFFSET_MS).toISOString().slice(0, 10);
}

export function toTaskRow(dto: TaskItemDto, now: Date): TaskRow {
  const typeLabel = taskTypeLabel(dto.type);
  const refCode = stringParam(dto.params ?? {}, ['orderNumber', 'grnNumber', 'rmaNumber', 'refCode']) ?? '';
  const dueDay = dto.dueOn === null ? '' : formatAdminDay(dto.dueOn);
  return {
    itemKey: dto.itemKey,
    type: dto.type,
    typeLabel,
    title: refCode === '' ? typeLabel : nt('dashboardHome.task.titleWithRef', { type: typeLabel, ref: refCode }),
    refCode,
    refId: dto.refId,
    details: taskDetails({ ...dto, params: dto.params ?? {} }),
    dueLabel: dto.dueOn === null ? null : nt('dashboardHome.task.due', { day: dueDay === '' ? dto.dueOn : dueDay }),
    dueToday: dto.dueOn !== null && dto.dueOn.slice(0, 10) === istDateString(now),
    createdLabel: formatAdminDate(dto.createdAt, now),
    done: dto.state === 'DONE',
    warehouseId: dto.warehouseId,
  };
}

/** Free-text match over the title, reference code and ids (mobile filterTaskRows). */
export function filterTaskRows(rows: readonly TaskRow[], query: string): TaskRow[] {
  const q = query.trim().toLowerCase();
  if (q === '') return [...rows];
  return rows.filter((row) =>
    [row.title, row.refCode, row.refId, row.itemKey, row.details ?? ''].some((v) => v.toLowerCase().includes(q)),
  );
}

/** A cursor page into the loaded rows: a reset replaces, a next page appends (keys kept unique). */
export function mergeTaskPage(existing: readonly TaskRow[], page: readonly TaskRow[], reset: boolean): TaskRow[] {
  if (reset) return [...page];
  const seen = new Set(existing.map((r) => r.itemKey));
  return [...existing, ...page.filter((r) => !seen.has(r.itemKey))];
}

// ─── Counts ──────────────────────────────────────────────────────────────────

/** The Assigned Tasks row subtitle from GET /admin/tasks/summary `open`; null until it loads. */
export function openTasksText(open: number | null | undefined): string | null {
  if (typeof open !== 'number' || !Number.isFinite(open)) return null;
  return nt(open === 1 ? 'tasks.entry.subtitle.one' : 'tasks.entry.subtitle.other', { count: open });
}

export interface TaskKpi {
  label: string;
  value: string;
}

/** Task KPI tiles (mobile taskKpis + summarizeTaskCounts); '—' until loaded, never a fake 0. */
export function taskKpis(summary: TaskSummaryDto | null | undefined): TaskKpi[] {
  const known = summary !== null && summary !== undefined;
  const by = summary?.byType ?? {};
  const n = (type: TaskType): number => by[type] ?? 0;
  const value = (count: number): string => (known ? String(count) : nt('dashboardHome.noValue'));
  return [
    { label: nt('dashboardHome.task.kpi.open'), value: value(summary?.open ?? 0) },
    { label: nt('dashboardHome.task.kpi.qc'), value: value(n('GOODS_RECEIPT_QC')) },
    { label: nt('dashboardHome.task.kpi.orders'), value: value(n('ORDER_PACK') + n('ORDER_DISPATCH') + n('ORDER_PICKUP_OTP')) },
    { label: nt('dashboardHome.task.kpi.returns'), value: value(n('RETURN_INSPECTION') + n('RETURN_APPROVAL')) },
  ];
}

/** A warehouse's display name from the real list, or the neutral "Warehouse" (mobile warehouseLabel). */
export function warehouseNameOf(warehouses: readonly { id: string; name: string }[], warehouseId: string): string {
  return warehouses.find((w) => w.id === warehouseId)?.name ?? nt('dashboardHome.warehouse.unknown');
}
