/**
 * Calls `onActive` every time the app returns to the foreground. Used by the checkout screen to
 * re-read an unpaid order before the customer can use a stale payment page (BR-330): the order may
 * have been cancelled, or its stock moved, while the app sat in the background.
 *
 * `AppState` is read defensively: a test double of `react-native` may not export it, and the
 * subscription is only a convenience (the status is re-read before the sheet opens regardless).
 */
import * as ReactNative from 'react-native';

export function onAppForeground(onActive: () => void): () => void {
  let appState: typeof ReactNative.AppState | undefined;
  try {
    appState = ReactNative.AppState;
  } catch {
    appState = undefined;
  }
  const sub = appState?.addEventListener?.('change', (next) => {
    if (next === 'active') onActive();
  });
  return () => {
    sub?.remove?.();
  };
}
