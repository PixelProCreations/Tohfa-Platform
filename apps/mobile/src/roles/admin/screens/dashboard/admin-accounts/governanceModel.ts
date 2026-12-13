/**
 * Pure decisions behind the two governance screens: the Role Permissions
 * Matrix (GET /roles, BR-109) and Admin Promotion Requests (/admin/promotions,
 * BR-114 / BR-117).
 *
 * Every gate here reads a docs/rbac.json code through `can`, never a role name.
 * The server enforces each one again (root CLAUDE.md 2.1); these only decide
 * what is worth rendering so no admin is offered a button that would 403.
 *
 * No React and no react-native import: tests/admin_governance.test.ts runs it
 * in plain Node.
 */
import { ApiError } from '../../../../../shell/api/client';
import type { PromotionRequestDto } from '../../../api/promotions';
import { adminErrorKey } from '../../../api/errors';
import type { TranslationKey } from '../../../i18n';
import type { Can } from '../../../permissions/can';
import { ADMIN_NO_VALUE } from '../../../utils/noValue';
import {
  ADMIN_ACCOUNT_CODES,
  canOpenAdminDirectory,
  promotionActions,
  type MatrixCell,
  type MatrixRow,
  type RoleDefinitionLike,
} from './adminAccountsModel';

// ─── Permissions matrix (BR-109) ─────────────────────────────────────────────

export type Gate = { available: boolean };

/** GET /roles needs role.definition.view; without it nothing is requested. */
export function matrixGate(can: Can): Gate {
  return { available: can(ADMIN_ACCOUNT_CODES.roleView) };
}

const SCOPE_LABEL_KEYS = {
  all: 'adminGovernance.matrix.scope.all',
  own: 'adminGovernance.matrix.scope.own',
  view: 'adminGovernance.matrix.scope.view',
  conditional: 'adminGovernance.matrix.scope.conditional',
} as const satisfies Record<MatrixCell['scope'], TranslationKey>;

/** The translated label of one cell; null is a role that does not hold the code. */
export function scopeLabelKey(cell: MatrixCell | null): TranslationKey {
  return cell === null ? 'adminGovernance.matrix.scope.none' : SCOPE_LABEL_KEYS[cell.scope];
}

/** Client-side search over what the screen already loaded: code, description or module. */
export function filterMatrixRows(rows: readonly MatrixRow[], query: string): MatrixRow[] {
  const q = query.trim().toLowerCase();
  if (q === '') return [...rows];
  return rows.filter(
    (r) => r.code.toLowerCase().includes(q) || r.description.toLowerCase().includes(q) || r.module.toLowerCase().includes(q),
  );
}

export interface MatrixGroup {
  module: string;
  rows: MatrixRow[];
}

/** Consecutive rows of one module become one group (permissionMatrix already sorts by module). */
export function groupRowsByModule(rows: readonly MatrixRow[]): MatrixGroup[] {
  const groups: MatrixGroup[] = [];
  for (const row of rows) {
    const last = groups[groups.length - 1];
    if (last !== undefined && last.module === row.module) last.rows.push(row);
    else groups.push({ module: row.module, rows: [row] });
  }
  return groups;
}

/**
 * The roles to draw a column for, in server order. `selected` null means
 * "every role the server returned"; codes the server no longer returns are
 * dropped, and a selection left empty that way falls back to every role.
 */
export function visibleRoleCodes(allCodes: readonly string[], selected: readonly string[] | null): string[] {
  if (selected === null) return [...allCodes];
  const kept = allCodes.filter((c) => selected.includes(c));
  return kept.length === 0 ? [...allCodes] : kept;
}

/** Toggle one role in or out of the comparison; the last remaining role cannot be removed. */
export function toggleRoleSelection(selected: readonly string[] | null, code: string, allCodes: readonly string[]): string[] {
  const current = visibleRoleCodes(allCodes, selected);
  if (current.includes(code)) {
    return current.length === 1 ? current : current.filter((c) => c !== code);
  }
  return allCodes.filter((c) => c === code || current.includes(c));
}

// ─── Promotion requests (BR-114 / BR-117) ────────────────────────────────────

/** GET /admin/promotions needs admin.promotion.view; without it nothing is requested. */
export function requestsGate(can: Can): Gate {
  return { available: promotionActions(can).view };
}

/** Approve and Reject are separate codes and drawn separately. */
export function requestDecisionButtons(can: Can): { approve: boolean; reject: boolean } {
  const actions = promotionActions(can);
  return { approve: actions.approve, reject: actions.reject };
}

/**
 * A request carries only the target's id; GET /admin/accounts/{id} (any-of
 * admin.staff.list_view / role.definition.view) gives the name. A caller with
 * neither sees a dash rather than a request that would 403.
 */
export function targetLookupEnabled(can: Can): boolean {
  return canOpenAdminDirectory(can);
}

/** The server's role name, or the role code when the definitions are not loaded. */
export function roleLabel(code: string, roles: readonly RoleDefinitionLike[]): string {
  return roles.find((r) => r.code === code)?.name ?? code;
}

const SHORT_ID_LENGTH = 8;

/** The first block of a UUID, enough to tell two requesters apart on a card. */
export function shortId(id: string): string {
  return id.slice(0, SHORT_ID_LENGTH);
}

export interface PromotionCardModel {
  id: string;
  targetName: string;
  fromRoleLabel: string;
  toRoleLabel: string;
  reason: string | null;
  /** ISO instant; the screen formats it in IST. */
  requestedAt: string;
  requestedByShort: string;
}

export function promotionCardModel(
  dto: PromotionRequestDto,
  roles: readonly RoleDefinitionLike[],
  targetName: string | undefined,
): PromotionCardModel {
  return {
    id: dto.id,
    targetName: targetName ?? ADMIN_NO_VALUE,
    fromRoleLabel: roleLabel(dto.fromRole, roles),
    toRoleLabel: roleLabel(dto.toRole, roles),
    reason: dto.reason,
    requestedAt: dto.createdAt,
    requestedByShort: shortId(dto.requestedBy),
  };
}

/** docs/openapi.yaml ApprovePromotionRequest / RejectPromotionRequest `note.maxLength`. */
export const DECISION_NOTE_MAX = 500;

/** A blank note is not sent; one past the contract's limit is refused before the request. */
export function normalizeDecisionNote(raw: string): { ok: true; note: string | undefined } | { ok: false } {
  const note = raw.trim();
  if (note === '') return { ok: true, note: undefined };
  if (note.length > DECISION_NOTE_MAX) return { ok: false };
  return { ok: true, note };
}

/**
 * BR-114 rules 2-4: a decided request is 409 INVALID_STATE_TRANSITION, a stale
 * one (target no longer holds fromRole) 409 CONFLICT, the caller's own account
 * or a missing grant 403. Each gets a message that says which; anything else
 * goes through the shared admin error mapping.
 */
export function decisionErrorKey(err: unknown): TranslationKey {
  if (err instanceof ApiError) {
    switch (err.problem.code) {
      case 'INVALID_STATE_TRANSITION':
        return 'adminGovernance.requests.error.alreadyDecided';
      case 'CONFLICT':
        return 'adminGovernance.requests.error.stale';
      case 'FORBIDDEN':
        return 'adminGovernance.requests.error.forbidden';
      case 'NOT_FOUND':
        return 'adminGovernance.requests.error.notFound';
      default:
        break;
    }
  }
  return adminErrorKey(err);
}
