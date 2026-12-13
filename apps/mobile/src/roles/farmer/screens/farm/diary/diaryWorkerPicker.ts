/**
 * Turning a REGISTERED worker (Workforce module roster) into a diary Step 3
 * worker row, and telling whether that worker is already in the entry.
 *
 * The diary stores each worker's name, role, hours, wage and payment status
 * on the entry. A row picked here also keeps `registeredWorkerId`, which
 * Step 3's `toWorkerInputs` sends as `workerId` so the server can count that
 * labour in the worker's payroll (BR-273). Typed rows carry no id.
 */
import { fromPaise } from '@tohfa/shared-types';
import type { Worker } from '../../../api/workforce';

/**
 * The unit the Step 3 row's wage is entered in: the row reads "₹ … /hr"
 * (`farmer.farmDiary.newEntry.step3.perHrUnit`). A registered wage is only
 * copied into the row when it is in this same unit. The Workforce module
 * today stores 'daily' or 'monthly' wages, and turning a day's wage into an
 * hourly one would mean guessing the hours in a working day -- so those are
 * left empty for the farmer to enter.
 */
export const DIARY_ROW_WAGE_PAY_TYPE = 'hourly';

export interface RegisteredWorkerPrefill {
  registeredWorkerId: string;
  name: string;
  role: string;
  /** Integer paise (root CLAUDE.md §2.2); 0 when the wage is left for the farmer. */
  wageRatePaise: number;
  /** Rupee text for the wage input ('' when left for the farmer). */
  wageRateInput: string;
}

export function registeredWorkerPrefill(worker: Worker): RegisteredWorkerPrefill {
  const sameUnit =
    worker.payType === DIARY_ROW_WAGE_PAY_TYPE &&
    Number.isSafeInteger(worker.payRatePaise) &&
    worker.payRatePaise > 0;
  return {
    registeredWorkerId: worker.id,
    name: worker.name.trim(),
    role: worker.roleTitle?.trim() ?? '',
    wageRatePaise: sameUnit ? worker.payRatePaise : 0,
    wageRateInput: sameUnit ? fromPaise(worker.payRatePaise) : '',
  };
}

/** The parts of a Step 3 row this check needs. */
export interface DiaryWorkerRowIdentity {
  registeredWorkerId?: string | undefined;
  name: string;
  role: string;
}

function normalise(value: string): string {
  return value.trim().replace(/\s+/g, ' ').toLowerCase();
}

/**
 * A registered worker is already in the entry when a row was picked for them
 * (its hidden `registeredWorkerId` matches -- even after the farmer edited the
 * name), or when any row, typed by hand or not, has their same name and role.
 */
export function isRegisteredWorkerAlreadyAdded(
  rows: readonly DiaryWorkerRowIdentity[],
  worker: Worker,
): boolean {
  const prefill = registeredWorkerPrefill(worker);
  const name = normalise(prefill.name);
  const role = normalise(prefill.role);
  return rows.some(
    (row) =>
      row.registeredWorkerId === worker.id ||
      (name !== '' && normalise(row.name) === name && normalise(row.role) === role),
  );
}
