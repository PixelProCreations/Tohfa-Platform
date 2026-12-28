/**
 * How an inventory screen reads the warehouses its caller may see. No Angular imports, so it is
 * unit-tested directly (apps/admin-web/test/readable-warehouses.logic.test.ts).
 *
 * `GET /warehouses` is `warehouse.all.view` only: a Sub Warehouse Admin gets 403, not a scoped list,
 * so its own warehouse is read by id (`GET /warehouses/{id}`, `warehouse.own.view`). This only picks
 * the call to make; the API decides what may be read (BR-30).
 */
import { catchError, forkJoin, map, of, type Observable } from 'rxjs';
import { ownWarehouseIds } from './storage-locations.logic';

export type WarehouseReadPlan = { kind: 'list' } | { kind: 'byId'; ids: readonly string[] };

export function warehouseReadPlan(
  can: (code: string) => boolean,
  roles: readonly { warehouseId?: string | null }[],
): WarehouseReadPlan {
  if (can('warehouse.all.view')) return { kind: 'list' };
  return { kind: 'byId', ids: can('warehouse.own.view') ? ownWarehouseIds(roles) : [] };
}

/** How a warehouse picker opens. */
export interface WarehouseSelection {
  /** '' for every warehouse in scope. */
  initialId: string;
  /** Whether the picker offers "All warehouses". */
  showAll: boolean;
}

/** An own-warehouse admin opens on its warehouse. With none assigned "All" stays, or the picker would be blank. */
export function warehouseSelection(plan: WarehouseReadPlan): WarehouseSelection {
  const first = plan.kind === 'byId' ? plan.ids[0] : undefined;
  return first === undefined ? { initialId: '', showAll: true } : { initialId: first, showAll: false };
}

/** One failed own-warehouse read is skipped; when all of them fail the first error is passed on. */
export function readWarehouses<T>(
  plan: WarehouseReadPlan,
  listAll: () => Observable<T[]>,
  getOne: (id: string) => Observable<T>,
): Observable<T[]> {
  if (plan.kind === 'list') return listAll();
  if (plan.ids.length === 0) return of([]);
  type Settled = { ok: true; row: T } | { ok: false; error: unknown };
  return forkJoin(
    plan.ids.map((id) =>
      getOne(id).pipe(
        map((row): Settled => ({ ok: true, row })),
        catchError((error: unknown) => of<Settled>({ ok: false, error })),
      ),
    ),
  ).pipe(
    map((results) => {
      const rows = results.flatMap((r) => (r.ok ? [r.row] : []));
      const failed = results.find((r) => !r.ok);
      if (rows.length === 0 && failed !== undefined && !failed.ok) throw failed.error;
      return rows;
    }),
  );
}
