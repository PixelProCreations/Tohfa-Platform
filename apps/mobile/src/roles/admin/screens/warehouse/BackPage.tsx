/**
 * Android Back for the pages an admin shell opens.
 *
 * `BackPage` wraps one page and makes the phone's Back do what that page's own
 * arrow (`onBack`) does, so the two can never go to different places.
 *
 * The listener is a sibling placed BEFORE the page, and registers once: React
 * runs its effect first, so anything inside the page (a flow with its own
 * stack, a form that warns about unsaved changes) registers above it and gets
 * the press first. The press reaches this listener only when the page lets it.
 */
import React, { useEffect, useRef } from 'react';
import { BackHandler } from 'react-native';

/** Render it before the content it serves. `onBack` returns false to let the press through. */
export function HardwareBack({ onBack }: { onBack: () => boolean }): null {
  const latest = useRef(onBack);
  latest.current = onBack;
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => latest.current());
    return () => sub.remove();
  }, []);
  return null;
}

export function BackPage({ children }: { children: React.ReactElement<{ onBack?: (() => void) | undefined }> }): React.JSX.Element {
  const { onBack } = children.props;
  return (
    <>
      <HardwareBack
        onBack={() => {
          if (onBack === undefined) return false;
          onBack();
          return true;
        }}
      />
      {children}
    </>
  );
}
