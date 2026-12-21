/**
 * "The app came back to the foreground" as a plain subscribe function, so the hooks that use it
 * stay testable. React Native's AppState is read defensively: a test (or a host) that mocks
 * `react-native` without AppState simply gets no foreground events instead of a crash.
 */
import * as ReactNative from 'react-native';

export function subscribeToForeground(onForeground: () => void): () => void {
  try {
    const appState = ReactNative.AppState;
    const sub = appState.addEventListener('change', (next: string) => {
      if (next === 'active') onForeground();
    });
    return () => sub.remove();
  } catch {
    return () => {};
  }
}
