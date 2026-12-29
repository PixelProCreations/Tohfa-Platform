import { greaterThan, parseMoney, ScopeLevel, ZERO, type Money } from '@tohfa/shared-types';
import { writeAuditLog } from '../../audit/auditLog.js';
import type { Actor } from '../../auth/requireAuth.js';
import { pool, withTransaction, type Executor } from '../../db/pool.js';
import { beginIdempotent, idempotencyStore, requireIdempotencyKey } from '../../http/idempotency.js';
import { AppError } from '../../http/problem.js';
import { scopedWhere, type ResolvedScope, type ScopedWhere } from '../../rbac/requirePermission.js';
import { farmerScopeFilter } from '../admin-farmers/admin-farmers.service.js';
import { walletService } from '../wallet/wallet.service.js';
import {
  decodeDisputeCursor,
  disputesRepo,
  type AdminDisputeAccess,
  type DisputeDetailRecord,
  type DisputeNoteRecord,
  type LockedDispute,
} from './disputes.repo.js';
import type {
  CreateDisputeNoteBody,
  CreateFarmerDisputeBody,
  DisputeStatus,
  ListAdminDisputesQuery,
  ListFarmerDisputesQuery,
  MediateDisputeBody,
  MediationAction,
} from './disputes.schema.js';

const ACTION_TO_STATUS: Record<MediationAction, DisputeStatus> = {
  start_mediation: 'UNDER_MEDIATION',
  resolve: 'RESOLVED',
  escalate: 'ESCALATED',
  dismiss: 'DISMISSED',
};

/** BR-331c: the only legal steps. A status with no entry here is final. */
const ALLOWED_ACTIONS: Record<DisputeStatus, readonly MediationAction[]> = {
  OPEN: ['start_mediation', 'escalate', 'dismiss'],
  UNDER_MEDIATION: ['resolve', 'escalate', 'dismiss'],
  ESCALATED: ['resolve', 'dismiss'],
  RESOLVED: [],
  DISMISSED: [],
};

/**
 * A refusal is returned, not thrown, from inside the transaction so that its DENIED audit row
 * commits (BR-35b); the caller throws it afterwards. Same shape as the listings module (BR-29b).
 */
type TxOutcome<T> = { denied: AppError; result?: undefined } | { denied?: undefined; result: T };

function unwrap<T>(outcome: TxOutcome<T>): T {
  if (outcome.denied !== undefined) throw outcome.denied;
  return outcome.result;
}

function notFound(id: string): AppError {
  return new AppError('NOT_FOUND', { detail: `Dispute ${id} not found.` });
}

/**
 * BR-331a: which farmers' disputes the actor may reach. An `all` grant is unfiltered even when the
 * admin also has a farmer account: farmerScopeFilter would hide every dispute from them, while only
 * their own must be withheld (BR-331b). scopedWhere still confines a zone role to its zones.
 */
function disputeScopeFilter(scope: ResolvedScope): ScopedWhere {
  return scope.level === ScopeLevel.ALL ? scopedWhere(scope, { zoneColumn: 'f.zone_id' }) : farmerScopeFilter(scope);
}

function adminAccess(scope: ResolvedScope): AdminDisputeAccess {
  return { scope: disputeScopeFilter(scope), actor: { userId: scope.userId, farmerId: scope.farmerId } };
}

function isOwnDispute(scope: ResolvedScope, dispute: LockedDispute): boolean {
  return dispute.farmerUserId === scope.userId || (scope.farmerId !== undefined && dispute.farmerId === scope.farmerId);
}

async function auditDenied(
  tx: Executor,
  scope: ResolvedScope,
  dispute: LockedDispute,
  attemptedAction: MediationAction | 'add_note',
  reason: 'own_dispute' | 'settle_permission_required',
): Promise<void> {
  await writeAuditLog(tx, {
    actorId: scope.userId,
    actorRole: scope.roleCode,
    actionCode: reason === 'own_dispute' ? 'dispute.farmer.mediate' : 'dispute.farmer.settle',
    entityType: 'dispute',
    entityId: dispute.id,
    outcome: 'DENIED',
    before: { status: dispute.status },
    after: { attemptedAction, reason },
  });
}

/** BR-331b: nobody decides, or writes on, their own dispute, whatever role they act under. */
async function denyOwnDispute(
  tx: Executor,
  scope: ResolvedScope,
  dispute: LockedDispute,
  attemptedAction: MediationAction | 'add_note',
): Promise<AppError> {
  await auditDenied(tx, scope, dispute, attemptedAction, 'own_dispute');
  return new AppError('SELF_APPROVAL_FORBIDDEN', {
    detail: 'This dispute is your own; another admin must handle it.',
    meta: { attemptedAction },
  });
}

/** BR-331f / BR-331i: a settlement is capped by the claim and paid at most once per dispute. */
function assertSettlement(dispute: LockedDispute, amount: Money): void {
  if (!greaterThan(amount, ZERO)) return;
  if (dispute.payoutAdjustmentTxnId !== null) {
    throw new AppError('INVALID_STATE_TRANSITION', { detail: 'This dispute has already been settled with a payment.' });
  }
  if (dispute.claimAmount === null || greaterThan(amount, dispute.claimAmount)) {
    const message =
      dispute.claimAmount === null
        ? 'The farmer claimed no amount, so no payment can be made.'
        : 'Must not be more than the claimed amount.';
    throw new AppError('VALIDATION_FAILED', {
      detail: message,
      errors: { 'body.resolutionAmount': [message] },
    });
  }
}

function requireCursor(raw: string | undefined): { ts: string; id: string } | undefined {
  if (raw === undefined) return undefined;
  const decoded = decodeDisputeCursor(raw);
  if (!decoded) {
    throw new AppError('VALIDATION_FAILED', { detail: 'Invalid pagination cursor.' });
  }
  return decoded;
}

export function createDisputesService(db: Executor = pool) {
  return {
    async listAdmin(scope: ResolvedScope, query: ListAdminDisputesQuery) {
      return disputesRepo.list(db, {
        access: adminAccess(scope),
        farmerId: query.farmerId,
        status: query.status,
        from: query.from,
        to: query.to,
        after: requireCursor(query.cursor),
        limit: query.limit,
      });
    },

    async getAdmin(scope: ResolvedScope, id: string) {
      const dispute = await disputesRepo.findForAdmin(db, id, adminAccess(scope));
      if (!dispute) throw notFound(id);
      return dispute;
    },

    /** `settleScope` is the actor's `dispute.farmer.settle` scope, null when they do not hold it. */
    async mediate(
      scope: ResolvedScope,
      settleScope: ResolvedScope | null,
      id: string,
      idempotencyKey: string | undefined,
      body: MediateDisputeBody,
    ): Promise<DisputeDetailRecord> {
      const key = requireIdempotencyKey(idempotencyKey);

      const outcome = await withTransaction(async (tx): Promise<TxOutcome<DisputeDetailRecord>> => {
        // Scope comes before the idempotency key, so a key can never replay a dispute the actor
        // may not see. The lock makes a concurrent decision wait and then see the new status.
        const existing = await disputesRepo.lockInScope(tx, id, disputeScopeFilter(scope));
        if (!existing) throw notFound(id);
        if (isOwnDispute(scope, existing)) {
          return { denied: await denyOwnDispute(tx, scope, existing, body.action) };
        }

        // Checked before the key is claimed: a denial commits, and must not leave a claimed key
        // with no response behind. No replay is lost: an actor without this permission can never
        // have a stored resolve or dismiss whose dispute is ESCALATED now, since both are final.
        const decidesEscalated = existing.status === 'ESCALATED' && ALLOWED_ACTIONS.ESCALATED.includes(body.action);
        if (settleScope === null && (body.resolutionAmount !== undefined || decidesEscalated)) {
          await auditDenied(tx, scope, existing, body.action, 'settle_permission_required');
          return {
            denied: new AppError('FORBIDDEN', {
              detail: 'Paying a settlement or deciding an escalated dispute needs "dispute.farmer.settle".',
              meta: { permission: 'dispute.farmer.settle' },
            }),
          };
        }

        const idem = await beginIdempotent<DisputeDetailRecord>(idempotencyStore, tx, {
          actorUserId: scope.userId,
          key,
          operation: 'dispute.farmer.mediate',
          request: { disputeId: existing.id, body },
        });
        if (idem.replay) return { result: idem.response };

        if (!ALLOWED_ACTIONS[existing.status].includes(body.action)) {
          throw new AppError('INVALID_STATE_TRANSITION', {
            detail: `A dispute that is ${existing.status} cannot take the action "${body.action}".`,
            meta: { status: existing.status, action: body.action },
          });
        }

        const nextStatus = ACTION_TO_STATUS[body.action];
        const resolutionAmount: Money | null =
          body.resolutionAmount !== undefined ? parseMoney(body.resolutionAmount) : null;

        let payoutTxnId: string | null = null;
        if (resolutionAmount !== null) {
          assertSettlement(existing, resolutionAmount);
          if (greaterThan(resolutionAmount, ZERO)) {
            const txn = await walletService.move(
              scope,
              {
                farmerId: existing.farmerId,
                // One settlement per dispute, whatever request key is used: the ledger's UNIQUE
                // key is the last line of defence behind the row lock.
                idempotencyKey: `dispute-settle:${existing.id}`,
                direction: 'CREDIT',
                type: 'ADJUSTMENT',
                amount: resolutionAmount,
                refType: 'dispute',
                refId: existing.id,
                remarks: `Dispute mediation settlement (${existing.disputeNumber})`,
                createdBy: scope.userId,
              },
              tx,
            );
            payoutTxnId = txn.id;
          }
        }

        const updated = await disputesRepo.updateMediation(tx, {
          id: existing.id,
          status: nextStatus,
          resolutionSummary: body.resolutionSummary ?? null,
          resolutionAmount,
          payoutAdjustmentTxnId: payoutTxnId,
          mediatedBy: scope.userId,
        });
        if (!updated) throw notFound(id);

        await writeAuditLog(tx, {
          actorId: scope.userId,
          actorRole: scope.roleCode,
          actionCode: 'dispute.farmer.mediate',
          entityType: 'dispute',
          entityId: existing.id,
          before: { status: existing.status, resolutionAmount: existing.resolutionAmount },
          after: {
            status: updated.status,
            resolutionAmount: updated.resolutionAmount,
            payoutAdjustmentTxnId: updated.payoutAdjustmentTxnId,
          },
          changedFields: [
            'status',
            ...(body.resolutionSummary === undefined ? [] : ['resolutionSummary']),
            ...(resolutionAmount === null ? [] : ['resolutionAmount']),
          ],
        });

        await idem.complete(updated);
        return { result: updated };
      });
      return unwrap(outcome);
    },

    async addNote(scope: ResolvedScope, id: string, body: CreateDisputeNoteBody): Promise<DisputeNoteRecord> {
      const outcome = await withTransaction(async (tx): Promise<TxOutcome<DisputeNoteRecord>> => {
        const existing = await disputesRepo.lockInScope(tx, id, disputeScopeFilter(scope));
        if (!existing) throw notFound(id);
        if (isOwnDispute(scope, existing)) {
          return { denied: await denyOwnDispute(tx, scope, existing, 'add_note') };
        }
        const note = await disputesRepo.insertNote(tx, {
          disputeId: id,
          authorId: scope.userId,
          authorRole: scope.roleCode,
          isInternal: body.isInternal,
          note: body.note,
        });
        await writeAuditLog(tx, {
          actorId: scope.userId,
          actorRole: scope.roleCode,
          actionCode: 'dispute.farmer.mediate',
          entityType: 'dispute_note',
          entityId: note.id,
          after: { disputeId: id, isInternal: body.isInternal },
        });
        return { result: note };
      });
      return unwrap(outcome);
    },

    async listFarmer(actor: Actor, query: ListFarmerDisputesQuery) {
      if (!actor.farmerId) {
        throw new AppError('FORBIDDEN', { detail: 'Authenticated farmer profile required.' });
      }
      return disputesRepo.list(db, {
        farmerId: actor.farmerId,
        status: query.status,
        after: requireCursor(query.cursor),
        limit: query.limit,
      });
    },

    async getFarmer(actor: Actor, id: string) {
      if (!actor.farmerId) {
        throw new AppError('FORBIDDEN', { detail: 'Authenticated farmer profile required.' });
      }
      const dispute = await disputesRepo.findById(db, id, {
        farmerId: actor.farmerId,
        includeInternalNotes: false,
      });
      if (!dispute) {
        throw new AppError('NOT_FOUND', { detail: `Dispute ${id} not found.` });
      }
      return dispute;
    },

    async createFarmer(actor: Actor, scope: ResolvedScope, body: CreateFarmerDisputeBody) {
      if (!actor.farmerId) {
        throw new AppError('FORBIDDEN', { detail: 'Authenticated farmer profile required.' });
      }
      const farmerId = actor.farmerId;
      return withTransaction(async (tx) => {
        // The same 404 for another farmer's record as for an unknown id, so neither is revealed.
        if (
          body.purchaseOrderId !== undefined &&
          !(await disputesRepo.purchaseOrderBelongsTo(tx, body.purchaseOrderId, farmerId))
        ) {
          throw new AppError('NOT_FOUND', { detail: 'Purchase order not found.' });
        }
        if (body.orderId !== undefined && !(await disputesRepo.orderSoldProduceOf(tx, body.orderId, farmerId))) {
          throw new AppError('NOT_FOUND', { detail: 'Order not found.' });
        }

        const created = await disputesRepo.insertDispute(tx, {
          farmerId,
          purchaseOrderId: body.purchaseOrderId ?? null,
          orderId: body.orderId ?? null,
          subject: body.subject,
          description: body.description,
          claimAmount: body.claimAmount !== undefined ? parseMoney(body.claimAmount) : null,
          evidenceUrls: body.evidenceUrls,
        });
        await writeAuditLog(tx, {
          actorId: actor.userId,
          actorRole: scope.roleCode,
          actionCode: 'dispute.farmer.manage_own',
          entityType: 'dispute',
          entityId: created.id,
          after: {
            disputeNumber: created.disputeNumber,
            status: created.status,
            claimAmount: created.claimAmount,
            purchaseOrderId: created.purchaseOrderId,
            orderId: created.orderId,
          },
        });
        return created;
      });
    },
  };
}

export const disputesService = createDisputesService();
