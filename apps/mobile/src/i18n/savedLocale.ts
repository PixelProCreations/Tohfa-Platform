/**
 * The app language the person chose, kept on the device so a restart opens in
 * that language instead of English.
 *
 * One key for the farmer AND the customer catalogue: it is one app on one
 * phone, and the language pickers (Welcome, Role Selection, the profile
 * screens) are the person's choice for the whole app. Admin i18n does NOT use
 * this (src/roles/admin/i18n keeps its in-memory-only behaviour).
 *
 * AsyncStorage, not the Keychain: a language is not a secret. Every failure is
 * swallowed: losing the saved language only costs a restart in English; it
 * must never stop the app from opening or a language switch from working.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { LOCALES, type Locale } from './runtime';

export const SAVED_LOCALE_KEY = '@tohfa_locale';

function isLocale(value: unknown): value is Locale {
  return typeof value === 'string' && (LOCALES as readonly string[]).includes(value);
}

/** The saved language, or null when none was saved, it is unknown, or storage failed. */
export async function readSavedLocale(): Promise<Locale | null> {
  try {
    const raw = await AsyncStorage.getItem(SAVED_LOCALE_KEY);
    return isLocale(raw) ? raw : null;
  } catch {
    return null;
  }
}

export async function saveLocale(locale: Locale): Promise<void> {
  try {
    await AsyncStorage.setItem(SAVED_LOCALE_KEY, locale);
  } catch {
    // See the docblock: the in-memory switch already happened.
  }
}
