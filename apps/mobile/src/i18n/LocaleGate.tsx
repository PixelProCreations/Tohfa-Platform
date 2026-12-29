/**
 * Holds the app's first render until the saved language is applied, so the
 * first screen (Splash, then everything after it) opens in the language the
 * person chose last time instead of flashing English. Used once, by index.js.
 *
 * Restores the farmer AND customer catalogues (the one root, farmer/App.tsx,
 * hands off to the customer app at runtime). Admin i18n is untouched.
 *
 * The read is a single local AsyncStorage get, and it never rejects
 * (savedLocale.ts swallows failures), so the gate always opens; with nothing
 * saved, or storage unavailable, the app opens in English as before.
 */
import React, { useEffect, useState } from 'react';
import { restoreSavedLocale as restoreFarmerLocale } from './farmer';
import { restoreSavedLocale as restoreCustomerLocale } from './customer';

export function LocaleGate({ children }: { children: React.ReactNode }): React.JSX.Element | null {
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let active = true;
    void Promise.all([restoreFarmerLocale(), restoreCustomerLocale()]).finally(() => {
      if (active) setReady(true);
    });
    return () => {
      active = false;
    };
  }, []);

  return ready ? <>{children}</> : null;
}

/** `Component` wrapped in LocaleGate, for AppRegistry.registerComponent. */
export function withSavedLocale<P extends object>(Component: React.ComponentType<P>): React.ComponentType<P> {
  function WithSavedLocale(props: P): React.JSX.Element {
    return (
      <LocaleGate>
        <Component {...props} />
      </LocaleGate>
    );
  }
  return WithSavedLocale;
}
