/**
 * BR-262: "Switch account" between the farmer and the customer app for one
 * account that holds both roles (BR-135).
 *
 * WHY THE SERVER DOES THE SWITCH: the session is re-issued by
 * `POST /auth/switch-role`, which checks the account really holds the role and
 * revokes the old session. The app never flips a local "active role" on its
 * own: the farmer and customer screens must run on a token issued for their
 * role (a CUSTOMER session carries no farmerId, BR-16), and a refresh keeps
 * that role. `canSwitchAccount` only decides whether to SHOW the option; the
 * server still refuses a role the account does not hold (ROLE_NOT_HELD).
 *
 * Pure, with the side effects injected, so plain-Node vitest pins the order.
 * Lives in shell because both role apps use it; imports nothing from roles.
 */

export type SwitchSide = 'FARMER' | 'CUSTOMER';

/** True only when the account holds both FARMER and CUSTOMER. */
export function canSwitchAccount(roles: readonly { code?: unknown }[] | null | undefined): boolean {
  const codes = new Set((roles ?? []).map((r) => r?.code));
  return codes.has('FARMER') && codes.has('CUSTOMER');
}

/** The side a switch from `current` opens. */
export function switchTargetFor(current: SwitchSide): SwitchSide {
  return current === 'FARMER' ? 'CUSTOMER' : 'FARMER';
}

export interface SwitchedSession {
  accessToken: string;
  refreshToken: string;
  user: { roles: { code?: unknown }[] };
}

export interface SwitchAccountSteps {
  /** `POST /auth/switch-role`; rejects with the server's problem on refusal. */
  callSwitch: (roleCode: SwitchSide) => Promise<SwitchedSession>;
  /**
   * Temporarily activates the newly issued access token in memory (without
   * persisting it) so the follow-up `/auth/me` verification can authenticate.
   */
  activateSession?: ((session: SwitchedSession) => void) | undefined;
  /** Follow-up `/auth/me` verification run BEFORE persisting the new tokens. */
  verifySession?: ((session: SwitchedSession) => Promise<void>) | undefined;
  /** Restores the previous tokens if `verifySession` fails. */
  restoreTokens?: (() => Promise<void>) | undefined;
  /** Persist the new pair where the refresh-on-401 path reads it, and set it in memory. */
  storeTokens: (accessToken: string, refreshToken: string) => Promise<void>;
  /** entryRole.ts: a cold start reopens the side switched to. */
  rememberEntry: (side: SwitchSide) => Promise<void>;
  /** Drop every query cache and per-account store of the side being left. */
  clearCaches: () => void;
}

/**
 * Runs the switch. Nothing local is persisted until both the server switch and
 * the optional follow-up `/auth/me` verification succeed; on any failure, old
 * tokens are restored and caches/entry-role stay untouched.
 */
export async function performAccountSwitch(
  target: SwitchSide,
  steps: SwitchAccountSteps,
): Promise<SwitchedSession> {
  const session = await steps.callSwitch(target);
  const roles = session.user?.roles ?? [];
  if (roles.length === 0 || roles.some((r) => r?.code !== target)) {
    throw new Error(`switch-role answered for a different role than ${target}`);
  }
  if (steps.verifySession !== undefined) {
    try {
      steps.activateSession?.(session);
      await steps.verifySession(session);
    } catch (error) {
      await steps.restoreTokens?.();
      throw error;
    }
  }
  await steps.storeTokens(session.accessToken, session.refreshToken);
  await steps.rememberEntry(target);
  steps.clearCaches();
  return session;
}
