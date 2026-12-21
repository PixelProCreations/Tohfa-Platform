/**
 * Loads the signed-in admin's GET /auth/me for a dashboard shell and does not give up quietly.
 *
 * Before this, three dashboards called /auth/me once and swallowed a failure, which left `can`
 * deny-all for the whole session with no hint and no way out. Now:
 *   - a failed call is retried after 1s / 2s / 4s (the same schedule the warehouse shells use,
 *     ./warehousePermissions.ts);
 *   - when every attempt has failed the status is 'error', so the screen can say so and offer Retry;
 *   - Retry, and the app coming back to the foreground while in 'error', start the loop again.
 *
 * An empty permission list from a SUCCESSFUL /me is a real answer and is kept as is. Nothing here
 * invents a permission: while loading or in error `user` is null and callers build a deny-all `can`.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { nextPermissionRetryDelay, permissionAttemptsExhausted } from './warehousePermissions';
import { subscribeToForeground } from './foreground';

export type AdminMeStatus = 'loading' | 'ready' | 'error';

export interface AdminMeState<T> {
  user: T | null;
  status: AdminMeStatus;
  /** Start again now (the banner's Retry button). No-op while a load is already in flight. */
  retry: () => void;
}

export function useAdminMe<T>(load: () => Promise<T>): AdminMeState<T> {
  const [user, setUser] = useState<T | null>(null);
  const [status, setStatus] = useState<AdminMeStatus>('loading');
  const [nonce, setNonce] = useState(0);
  const loadRef = useRef(load);
  loadRef.current = load;
  const statusRef = useRef<AdminMeStatus>('loading');
  statusRef.current = status;

  useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let failures = 0;
    setStatus('loading');

    const attempt = (): void => {
      loadRef
        .current()
        .then((me) => {
          if (cancelled) return;
          setUser(me);
          setStatus('ready');
        })
        .catch(() => {
          if (cancelled) return;
          failures += 1;
          if (permissionAttemptsExhausted(failures)) {
            setStatus('error');
            return;
          }
          timer = setTimeout(attempt, nextPermissionRetryDelay(failures, 'error'));
        });
    };
    attempt();

    return () => {
      cancelled = true;
      if (timer !== null) clearTimeout(timer);
    };
  }, [nonce]);

  const retry = useCallback(() => {
    if (statusRef.current === 'error') setNonce((n) => n + 1);
  }, []);

  // Coming back to the app is the moment a flaky connection has usually recovered.
  useEffect(() => subscribeToForeground(retry), [retry]);

  return { user, status, retry };
}
