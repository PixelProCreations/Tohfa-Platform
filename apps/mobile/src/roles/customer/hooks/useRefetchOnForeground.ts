import { useEffect, useRef } from 'react';
import { AppState } from 'react-native';
import { shouldRefetchOnForeground } from '../api/notifications';

/**
 * Calls `refetch` when the app returns to the foreground. The shared query
 * client does not wire TanStack's focusManager to AppState, so
 * `refetchOnWindowFocus` never fires on React Native (live check D-14).
 */
export function useRefetchOnForeground(refetch: () => unknown): void {
  const refetchRef = useRef(refetch);
  refetchRef.current = refetch;
  useEffect(() => {
    let prev: string = AppState.currentState ?? 'active';
    const sub = AppState.addEventListener('change', (next) => {
      if (shouldRefetchOnForeground(prev, next)) void refetchRef.current();
      prev = next;
    });
    return () => sub.remove();
  }, []);
}
