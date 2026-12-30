import { t, type TranslationKey } from '../../../../../i18n/farmer';

/**
 * Translate a `farmer.registration.step5.*` key. Single place for the cast so call sites stay
 * readable; also adapts `t` to the review model's loose `Translate` signature (`modelT`).
 */
export function s5(key: string, params?: Record<string, string | number>): string {
  return t(`farmer.registration.step5.${key}` as TranslationKey, params);
}

/** Full-key translator handed to `buildReviewSections` (the model uses full key strings). */
export function modelT(key: string, params?: Record<string, string | number>): string {
  return t(key as TranslationKey, params);
}
