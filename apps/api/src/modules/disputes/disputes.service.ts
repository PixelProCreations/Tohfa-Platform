import { greaterThan, parseMoney, ZERO, type Money } from '@tohfa/shared-types';
import { writeAuditLog } from '../../audit/auditLog.js';
import type { Actor } from '../../auth/requireAuth.js';
import { pool, withTransaction, type Executor } from '../../db/pool.js';
import { AppError } from '../../http/problem.js';
import type { ResolvedScope } from '../../rbac/requirePermission.js';
import { walletService } from '../wallet/wallet.service.js';
import { decodeDisputeCursor, disputesRepo } from './disputes.repo.js';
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
    async listAdmin(query: ListAdminDisputesQuery) {
      return disputesRepo.list(db, {
        farmerId: query.farmerId,
        status: query.status,
        from: query.from,
        to: query.to,
        after: requireCursor(query.cursor),
        limit: query.limit,
      });
    },

    async getAdmin(id: string) {
      const dispute = await disputesRepo.findById(db, id, { includeInternalNotes: true });
      if (!dispute) {
        throw new AppError('NOT_FOUND', { detail: `Dispute ${id} not found.` });
      }
      return dispute;
    },

    async mediate(scope: ResolvedScope, id: string, idempotencyKey: string | undefined, body: MediateDisputeBody) {
      const key = idempotencyKey?.trim();
      if (!key) {
        throw new AppError('VALIDATION_FAILED', { detail: 'Idempotency-Key header is required.' });
      }

      return withTransaction(async (tx) => {
        const replayed = await disputesRepo.findByMediationIdempotencyKey(tx, key);
        if (replayed) {
          return { dispute: replayed, replayed: true };
        }

        const existing = await disputesRepo.findById(tx, id, { includeInternalNotes: true });
        if (!existing) {
          throw new AppError('NOT_FOUND', { detail: `Dispute ${id} not found.` });
        }

        const nextStatus = ACTION_TO_STATUS[body.action];
        const resolutionAmount: Money | null =
          body.resolutionAmount !== undefined ? parseMoney(body.resolutionAmount) : null;

        let payoutTxnId: string | null = null;
        if (body.action === 'resolve' && resolutionAmount !== null && greaterThan(resolutionAmount, ZERO)) {
          const txn = await walletService.move(
            scope,
            {
              farmerId: existing.farmerId,
              idempotencyKey: `dispute-mediate:${existing.id}:${key}`,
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

        const updated = await disputesRepo.updateMediation(tx, {
          id: existing.id,
          status: nextStatus,
          resolutionSummary: body.resolutionSummary,
          resolutionAmount,
          payoutAdjustmentTxnId: payoutTxnId,
          mediatedBy: scope.userId,
          idempotencyKey: key,
        });

        await writeAuditLog(tx, {
          actorId: scope.userId,
          actorRole: scope.roleCode,
          actionCode: 'dispute.farmer.mediate',
          entityType: 'dispute',
          entityId: existing.id,
          before: { status: existing.status, resolutionAmount: existing.resolutionAmount },
          after: {
            status: nextStatus,
            resolutionAmount,
            payoutAdjustmentTxnId: payoutTxnId,
          },
          changedFields: ['status', 'resolutionSummary', 'resolutionAmount'],
        });

        return { dispute: updated!, replayed: false };
      });
    },

    async addNote(scope: ResolvedScope, id: string, body: CreateDisputeNoteBody) {
      return withTransaction(async (tx) => {
        const existing = await disputesRepo.findById(tx, id, { includeInternalNotes: true });
        if (!existing) {
          throw new AppError('NOT_FOUND', { detail: `Dispute ${id} not found.` });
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
        return note;
      });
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

    async createFarmer(actor: Actor, body: CreateFarmerDisputeBody) {
      if (!actor.farmerId) {
        throw new AppError('FORBIDDEN', { detail: 'Authenticated farmer profile required.' });
      }
      return disputesRepo.insertDispute(db, {
        farmerId: actor.farmerId,
        purchaseOrderId: body.purchaseOrderId ?? null,
        orderId: body.orderId ?? null,
        subject: body.subject,
        description: body.description,
        claimAmount: body.claimAmount !== undefined ? parseMoney(body.claimAmount) : null,
        evidenceUrls: body.evidenceUrls,
      });
    },
  };
}

export const disputesService = createDisputesService();
